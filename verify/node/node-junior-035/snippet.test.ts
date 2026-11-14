// Characterization harness for the mail module. The improved version replaces sendMail and its
// flag with two named functions, so the harness goes through the three senders every caller uses:
// whatever message the original hands to the transport, and whatever id it returns, the target must
// hand over and return too. Expected values come from the original, loaded explicitly. The pinned
// cases at the end spell out the two kinds of message, and pin that a failed send still rejects and
// that a missing user still throws before anything is sent.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTarget } from '../../_lib/target';
import { sent, transport } from './transport.js';

interface User {
  email: string;
}
interface Parcel {
  trackingCode: string;
  status: string;
  eta: string;
}
interface Digest {
  sent: number;
  received: number;
}
interface Mailer {
  sendPasswordReset(user: User, resetLink: string): Promise<string>;
  sendDeliveryUpdate(user: User, parcel: Parcel): Promise<string>;
  sendWeeklyDigest(user: User, digest: Digest): Promise<string>;
}

const target = await loadTarget<Mailer>(import.meta.url);
const original = await loadTarget<Mailer>(import.meta.url, 'original');

/** Runs one send and returns what reached the transport and what the sender returned. */
async function capture(send: () => Promise<string>) {
  sent.length = 0;
  const id = await send();
  return { id, messages: [...sent] };
}

const users: User[] = [
  { email: 'ana@example.org' },
  { email: 'li.wei+parcels@example.net' },
  { email: 'Jörg <jorg@example.de>' },
];
const parcels: Parcel[] = [
  { trackingCode: 'PX-1001', status: 'out for delivery', eta: 'today by 18:00' },
  { trackingCode: 'PX-2002', status: 'held at the depot', eta: 'Monday' },
];
const digests: Digest[] = [
  { sent: 0, received: 0 },
  { sent: 3, received: 12 },
];
const resetLinks = ['https://parcelly.example/reset/abc123', 'https://parcelly.example/reset/?t=a&b=1'];

beforeEach(() => {
  sent.length = 0;
});

describe('every sender hands the transport the same message as the original', () => {
  it('password resets', async () => {
    for (const user of users) {
      for (const link of resetLinks) {
        const expected = await capture(() => original.sendPasswordReset(user, link));
        expect(expected.messages).toHaveLength(1);
        expect(await capture(() => target.sendPasswordReset(user, link))).toEqual(expected);
      }
    }
  });

  it('delivery updates', async () => {
    for (const user of users) {
      for (const parcel of parcels) {
        const expected = await capture(() => original.sendDeliveryUpdate(user, parcel));
        expect(expected.messages).toHaveLength(1);
        expect(await capture(() => target.sendDeliveryUpdate(user, parcel))).toEqual(expected);
      }
    }
  });

  it('weekly digests', async () => {
    for (const user of users) {
      for (const digest of digests) {
        const expected = await capture(() => original.sendWeeklyDigest(user, digest));
        expect(expected.messages).toHaveLength(1);
        expect(await capture(() => target.sendWeeklyDigest(user, digest))).toEqual(expected);
      }
    }
  });
});

describe('pinned cases', () => {
  const ana = users[0];
  const anaLink = 'https://parcelly.example/unsubscribe?u=ana%40example.org';

  it('sends a password reset as text only, with no way to unsubscribe', async () => {
    expect(await capture(() => target.sendPasswordReset(ana, resetLinks[0]))).toEqual({
      id: 'msg-1',
      messages: [
        {
          from: 'Parcelly <hello@parcelly.example>',
          to: 'ana@example.org',
          subject: 'Reset your Parcelly password',
          text: 'Someone asked to reset your password. Choose a new one here: https://parcelly.example/reset/abc123',
        },
      ],
    });
  });

  it('sends a digest as HTML and text, with the unsubscribe link in both and in the header', async () => {
    const { messages } = await capture(() => target.sendWeeklyDigest(ana, digests[1]));
    expect(messages).toEqual([
      {
        from: 'Parcelly <hello@parcelly.example>',
        to: 'ana@example.org',
        subject: 'Your week with Parcelly',
        html: `<p>This week you sent 3 parcels and received 12.</p><footer><a href="${anaLink}">Unsubscribe</a></footer>`,
        text: `This week you sent 3 parcels and received 12.\n\nUnsubscribe: ${anaLink}`,
        headers: { 'List-Unsubscribe': `<${anaLink}>` },
      },
    ]);
  });

  it('gives a delivery update the unsubscribe link and the tracking code in the subject', async () => {
    const { messages } = await capture(() => target.sendDeliveryUpdate(ana, parcels[0]));
    expect(messages[0]).toMatchObject({
      subject: 'Parcel PX-1001: out for delivery',
      text: `Your parcel PX-1001 is out for delivery. Expected today by 18:00.\n\nUnsubscribe: ${anaLink}`,
      headers: { 'List-Unsubscribe': `<${anaLink}>` },
    });
  });

  it('leaves the caller objects untouched', async () => {
    const user = { email: 'ana@example.org' };
    const parcel = { ...parcels[1] };
    await target.sendDeliveryUpdate(user, parcel);
    expect(user).toEqual({ email: 'ana@example.org' });
    expect(parcel).toEqual(parcels[1]);
  });

  it('rejects with the provider error when a send fails, as the original does', async () => {
    const failure = new Error('provider unavailable');
    vi.spyOn(transport, 'send').mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    await expect(original.sendWeeklyDigest(ana, digests[0])).rejects.toBe(failure);
    await expect(target.sendWeeklyDigest(ana, digests[0])).rejects.toBe(failure);
    vi.restoreAllMocks();
  });

  it('throws before sending anything when there is no user, as the original does', () => {
    const missing = undefined as unknown as User;
    expect(() => original.sendWeeklyDigest(missing, digests[0])).toThrow(TypeError);
    expect(() => target.sendWeeklyDigest(missing, digests[0])).toThrow(TypeError);
    expect(() => target.sendPasswordReset(missing, resetLinks[0])).toThrow(TypeError);
    expect(sent).toEqual([]);
  });
});
