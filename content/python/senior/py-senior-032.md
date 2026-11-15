---
id: py-senior-032
title: Device command worker
headline: A catch-all around each send turns the shutdown cancel into one more retry
lang: python
level: senior
kind: bug
topic: errors
tags: [asyncio-cancellation, base-exception, graceful-shutdown, retry-loop]
smells: []
refactorings: []
bug_class: catching-too-broadly
domain: iot-telemetry
context: Part of a gateway service that relays operator commands (reboot, new sampling interval, config push) to field sensors over a persistent link. The service creates one `CommandWorker` at startup and awaits `stop()` in its shutdown hook.
est_minutes: 8
path: operations
notice_first: L46-51
---

## Code

```python
import asyncio
import logging
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from typing import Protocol

log = logging.getLogger("gateway.commands")

SEND_TIMEOUT_SECONDS = 10.0
MAX_ATTEMPTS = 3


class DeviceLink(Protocol):
    async def send(self, device_id: str, command: str, args: Mapping[str, object]) -> None: ...


@dataclass(frozen=True)
class Command:
    device_id: str
    name: str
    args: Mapping[str, object] = field(default_factory=dict)
    attempt: int = 1


@dataclass(frozen=True)
class Delivery:
    command: Command
    error: BaseException | None = None


class CommandWorker:
    def __init__(self, link: DeviceLink, max_attempts: int = MAX_ATTEMPTS) -> None:
        self._link = link
        self._max_attempts = max_attempts
        self._queue: asyncio.Queue[Command] = asyncio.Queue()
        self._task: asyncio.Task[None] | None = None
        self.undelivered: list[Delivery] = []

    def submit(self, command: Command) -> None:
        self._queue.put_nowait(command)

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._run(), name="device-commands")

    async def stop(self) -> None:
        if self._task is None:
            return
        task, self._task = self._task, None
        task.cancel()
        await asyncio.wait([task])

    async def _run(self) -> None:
        while True:
            command = await self._queue.get()
            delivery = await self._deliver(command)
            if delivery.error is not None:
                self._retry_or_give_up(delivery)

    async def _deliver(self, command: Command) -> Delivery:
        try:
            async with asyncio.timeout(SEND_TIMEOUT_SECONDS):
                await self._link.send(command.device_id, command.name, command.args)
        except BaseException as exc:
            return Delivery(command, exc)
        return Delivery(command)

    def _retry_or_give_up(self, delivery: Delivery) -> None:
        command = delivery.command
        if command.attempt < self._max_attempts:
            log.warning(
                "%s to %s failed on attempt %d: %r",
                command.name,
                command.device_id,
                command.attempt,
                delivery.error,
            )
            self._queue.put_nowait(replace(command, attempt=command.attempt + 1))
        else:
            log.error("giving up on %s to %s: %r", command.name, command.device_id, delivery.error)
            self.undelivered.append(delivery)
```

## Review

- L64-65 | bug | When `stop()` cancels the worker during a send, the `CancelledError` raised inside line 63 lands here, becomes a failed `Delivery`, and the command is queued again. The loop runs on and `stop()` waits on line 51 forever. Catch `Exception` instead, so cancellation, `KeyboardInterrupt` and `SystemExit` leave the task, and narrow the `Delivery.error` type to match.
- L46-51 | praise | `asyncio.wait([task])` waits for the worker without re-raising its `CancelledError`, and a cancellation aimed at `stop()` itself still propagates. The common `try: await task` / `except CancelledError: pass` cannot tell the two apart and swallows both.
- L39-40 | question | Commands live only in this in-memory queue, so every deploy drops whatever is still waiting, without a log line. Is that acceptable for reboots and config pushes, or should commands be persisted and acknowledged once delivered?
- L78 | design | A failed command goes straight back on the queue with no delay. When the link fails fast, a device that has dropped off the network uses up its three attempts within milliseconds, which is when waiting would help most. Requeue after a backoff, for example with `loop.call_later`, so the attempts are spread out.

## Write-up

### What to notice
Start at `stop()`, because shutdown is the one path that uses cancellation. Line 50 asks for it and line 51 waits for the task to end. `task.cancel()` does not stop anything by itself. It arranges for `CancelledError` to be raised at the `await` the task is suspended on, and the task ends only if that exception is allowed to leave the coroutine.

So list the places the worker can be suspended, and follow the exception from each. There are two. Idle, the worker waits on line 55; nothing catches there, the task ends and `stop()` returns. That is the case anyone tries by hand: start the service, stop it, done. Busy, it waits on line 63, inside a send. From there the exception leaves the `asyncio.timeout` block, which passes on a cancellation it did not cause, and reaches line 64.

`except BaseException` is the widest net Python has. Since Python 3.8, `CancelledError` derives from `BaseException` rather than `Exception`, so that ordinary `except Exception` handlers let it through. This one catches it. The cancellation becomes a failed delivery, `_retry_or_give_up` logs "failed on attempt 1: CancelledError()" and queues the command again, and the loop sends it again. The cancel request has been spent, and `stop()` is waiting for a task that will not end. Line 28 records the same decision as a type: a delivery can fail with anything, including the request to stop.

The dataclasses, `submit` and the logging calls are ordinary and can be skimmed.

### Why it matters
A gateway stops on every deploy. The orchestrator sends SIGTERM, the shutdown hook awaits `stop()`, and if a command is in flight the process does not exit. Kubernetes waits out the grace period, 30 seconds by default, and then kills the container. Each rollout takes the full grace period per instance, everything still queued is lost, and the command interrupted mid-send has been sent again during shutdown, so a sensor can receive the same reboot twice. `asyncio.run` hits the same wall at exit, because it cancels leftover tasks and waits for them.

The hang needs a send in flight, so a quiet gateway stops instantly. It shows up in production, under load, intermittently, and is easy to misread as a slow device.

### Fixed version
Two lines change: the handler catches `Exception`, and the `Delivery.error` type follows it.

```python
import asyncio
import logging
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from typing import Protocol

log = logging.getLogger("gateway.commands")

SEND_TIMEOUT_SECONDS = 10.0
MAX_ATTEMPTS = 3


class DeviceLink(Protocol):
    async def send(self, device_id: str, command: str, args: Mapping[str, object]) -> None: ...


@dataclass(frozen=True)
class Command:
    device_id: str
    name: str
    args: Mapping[str, object] = field(default_factory=dict)
    attempt: int = 1


@dataclass(frozen=True)
class Delivery:
    command: Command
    error: Exception | None = None


class CommandWorker:
    def __init__(self, link: DeviceLink, max_attempts: int = MAX_ATTEMPTS) -> None:
        self._link = link
        self._max_attempts = max_attempts
        self._queue: asyncio.Queue[Command] = asyncio.Queue()
        self._task: asyncio.Task[None] | None = None
        self.undelivered: list[Delivery] = []

    def submit(self, command: Command) -> None:
        self._queue.put_nowait(command)

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._run(), name="device-commands")

    async def stop(self) -> None:
        if self._task is None:
            return
        task, self._task = self._task, None
        task.cancel()
        await asyncio.wait([task])

    async def _run(self) -> None:
        while True:
            command = await self._queue.get()
            delivery = await self._deliver(command)
            if delivery.error is not None:
                self._retry_or_give_up(delivery)

    async def _deliver(self, command: Command) -> Delivery:
        try:
            async with asyncio.timeout(SEND_TIMEOUT_SECONDS):
                await self._link.send(command.device_id, command.name, command.args)
        except Exception as exc:
            return Delivery(command, exc)
        return Delivery(command)

    def _retry_or_give_up(self, delivery: Delivery) -> None:
        command = delivery.command
        if command.attempt < self._max_attempts:
            log.warning(
                "%s to %s failed on attempt %d: %r",
                command.name,
                command.device_id,
                command.attempt,
                delivery.error,
            )
            self._queue.put_nowait(replace(command, attempt=command.attempt + 1))
        else:
            log.error("giving up on %s to %s: %r", command.name, command.device_id, delivery.error)
            self.undelivered.append(delivery)
```

Every failure a send can report is still retried and then given up: `TimeoutError` from the timeout, `OSError` from the link, and any other `Exception`. A cancellation now ends the task, and the command in flight is dropped instead of sent again.

The other fixes each trade something:

- **Re-raise cancellation explicitly.** An `except asyncio.CancelledError: raise` clause above the broad one fixes the hang and is the right shape when the handler has a reason to see cancellation, such as logging which command was interrupted. If the `BaseException` clause stays behind it, `KeyboardInterrupt` and `SystemExit` are still retried.
- **Catch only what the link raises.** `except (OSError, TimeoutError)`, or the link's own error class, is the narrowest. A programming error, such as a `TypeError` from malformed args, then kills the worker instead of being retried three times: louder, but one bad command stops delivery to every device. `except Exception` keeps the loop alive, and the warning log is where such errors show up.
- **Stop by message instead of cancel.** A sentinel on the queue lets the loop return after the current send, so nothing is cut off mid-send. A silent device then holds shutdown for the full send timeout, so a cancel is still needed as the fallback, and the fallback still needs the narrow catch.

### Takeaways
- In async code, `except BaseException` and a bare `except:` catch cancellation. Catch `Exception` or narrower, and if you catch `CancelledError` to clean up, re-raise it.
- When a loop is built to never die, ask how it is meant to stop, and follow that signal to every `await` the loop can be suspended on.
- Test shutdown while work is in flight, not only while idle.

### Go deeper
- Python documentation, "Coroutines and Tasks", the section "Task Cancellation".
- Python documentation, "Built-in Exceptions", the section "Exception hierarchy".
- Kubernetes documentation, "Pod Lifecycle", the section "Termination of Pods".
