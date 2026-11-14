"""Shutdown and retry behavior of the device command worker.

The fake link records every send. With `block=True` a send never returns, like a device that has
stopped answering, so `stop()` always arrives while that send is in flight. Waiting is done by
yielding to the event loop a fixed number of times, not by sleeping on the wall clock.

On the original, the shutdown test fails by assertion: the cancellation is caught as a failed
delivery, the command is sent again, and `stop()` is still waiting. The other tests pin retry and
give-up behavior, which is the same in both versions. Each test cancels whatever the worker left
running, so nothing outlives it.
"""

import asyncio

from crg import load_target

mod = load_target()

WORKER_TASK = "device-commands"


class FakeLink:
    """`failures` maps a device id to the errors its next sends raise, one per send."""

    def __init__(self, failures=None, block=False):
        self.calls = []
        self.failures = {device: list(errors) for device, errors in (failures or {}).items()}
        self.block = block

    async def send(self, device_id, command, args):
        self.calls.append((device_id, command, dict(args)))
        if self.failures.get(device_id):
            raise self.failures[device_id].pop(0)
        if self.block:
            await asyncio.Event().wait()


async def spin(turns=50):
    for _ in range(turns):
        await asyncio.sleep(0)


def worker_tasks():
    return [t for t in asyncio.all_tasks() if t.get_name() == WORKER_TASK]


async def tear_down(*tasks):
    """Cancel until done: the original swallows a cancel that lands during a send."""
    for task in [*tasks, *worker_tasks()]:
        for _ in range(20):
            if task.done():
                break
            task.cancel()
            await spin(5)


async def test_stop_returns_while_a_send_is_in_flight():
    link = FakeLink(block=True)
    worker = mod.CommandWorker(link)
    worker.submit(mod.Command("sensor-17", "reboot"))
    worker.start()
    await spin()
    running = worker_tasks()
    assert link.calls == [("sensor-17", "reboot", {})]
    stopping = asyncio.create_task(worker.stop())
    await spin()
    try:
        assert stopping.done(), "stop() is still waiting for the worker"
        assert all(task.cancelled() for task in running)
        assert link.calls == [("sensor-17", "reboot", {})], "the command was sent again"
        assert worker.undelivered == []
    finally:
        await tear_down(stopping, *running)


async def test_stop_returns_while_the_worker_is_idle():
    worker = mod.CommandWorker(FakeLink())
    worker.start()
    await spin()
    running = worker_tasks()
    assert len(running) == 1
    stopping = asyncio.create_task(worker.stop())
    await spin()
    try:
        assert stopping.done()
        assert running[0].cancelled()
    finally:
        await tear_down(stopping, *running)


async def test_commands_are_sent_in_the_order_submitted():
    link = FakeLink()
    worker = mod.CommandWorker(link)
    worker.submit(mod.Command("sensor-17", "set-interval", {"seconds": 30}))
    worker.submit(mod.Command("sensor-04", "reboot"))
    worker.submit(mod.Command("sensor-17", "push-config", {"version": 12}))
    worker.start()
    await spin()
    try:
        assert link.calls == [
            ("sensor-17", "set-interval", {"seconds": 30}),
            ("sensor-04", "reboot", {}),
            ("sensor-17", "push-config", {"version": 12}),
        ]
        assert worker.undelivered == []
    finally:
        await worker.stop()
        await tear_down()


async def test_a_send_that_fails_once_is_delivered_on_the_retry():
    link = FakeLink(failures={"sensor-17": [ConnectionResetError("link dropped")]})
    worker = mod.CommandWorker(link)
    worker.submit(mod.Command("sensor-17", "reboot"))
    worker.start()
    await spin()
    try:
        assert link.calls == [("sensor-17", "reboot", {})] * 2
        assert worker.undelivered == []
    finally:
        await worker.stop()
        await tear_down()


async def test_a_command_that_keeps_failing_is_given_up_after_max_attempts():
    errors = [ConnectionResetError("link dropped"), TimeoutError(), OSError("no route to device")]
    link = FakeLink(failures={"sensor-17": errors})
    worker = mod.CommandWorker(link, max_attempts=3)
    worker.submit(mod.Command("sensor-17", "reboot"))
    worker.start()
    await spin()
    try:
        assert link.calls == [("sensor-17", "reboot", {})] * 3
        assert len(worker.undelivered) == 1
        given_up = worker.undelivered[0]
        assert given_up.command == mod.Command("sensor-17", "reboot", attempt=3)
        assert given_up.error is errors[2]
    finally:
        await worker.stop()
        await tear_down()


async def test_a_failing_device_does_not_stop_the_others():
    link = FakeLink(failures={"sensor-17": [ValueError("device rejected args")] * 2})
    worker = mod.CommandWorker(link, max_attempts=2)
    worker.submit(mod.Command("sensor-17", "set-interval", {"seconds": -5}))
    worker.submit(mod.Command("sensor-04", "reboot"))
    worker.start()
    await spin()
    try:
        assert ("sensor-04", "reboot", {}) in link.calls
        assert [d.command.device_id for d in worker.undelivered] == ["sensor-17"]
        assert len(worker_tasks()) == 1 and not worker_tasks()[0].done()
    finally:
        await worker.stop()
        await tear_down()
