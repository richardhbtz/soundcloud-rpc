import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('cross-fetch', () => ({ default: fetchMock }));

import { LastFmService } from './lastFmService';
import { WebhookService } from './webhookService';

// A server that accepts the connection and never answers: only the abort signal ends the request.
function hangUntilAborted(_url: unknown, init?: { signal?: AbortSignal }): Promise<never> {
    return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
    });
}

function makeStore(values: Record<string, unknown>) {
    const data = { ...values };
    return {
        get: (key: string) => data[key],
        set: (key: string, value: unknown) => {
            data[key] = value;
        },
    } as any;
}

describe('network requests give up on a silent server', () => {
    beforeEach(() => {
        // Expire the timeout straight away so the tests need no real 10 s wait.
        vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
            const controller = new AbortController();
            setTimeout(() => controller.abort(new Error('timeout')), 0);
            return controller.signal;
        });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        fetchMock.mockReset();
        fetchMock.mockImplementation(hangUntilAborted);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('webhook POST settles instead of hanging', async () => {
        const store = makeStore({ webhookEnabled: true, webhookUrl: 'https://example.test/hook' });
        const service = new WebhookService(store);
        const done = vi.fn();
        const pending = (service as any)
            .sendWebhook({ artist: 'a', track: 't', duration: 1, originUrl: 'u' })
            .then(done);

        await pending;
        expect(done).toHaveBeenCalled();
    });

    it('Last.fm scrobble request settles instead of hanging', async () => {
        const store = makeStore({
            lastFmSessionKey: 'sk',
            lastFmApiKey: 'key',
            lastFmSecret: 'secret',
        });
        const service = new LastFmService({} as any, store);
        const pending = (service as any).sendLastFmRequest('track.scrobble', { artist: 'a' });

        await expect(pending).resolves.toBeNull();
    });

    it('Last.fm getSession does not reject when the request fails', async () => {
        const store = makeStore({ lastFmSecret: 'secret' });
        const service = new LastFmService({} as any, store);
        const pending = (service as any).getLastFmSession('key', 'token');
        const outcome = pending.then(
            () => 'resolved',
            () => 'rejected',
        );

        await expect(outcome).resolves.toBe('resolved');
    });
});
