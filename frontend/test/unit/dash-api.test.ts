// @vitest-environment jsdom
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DashApi } from '../../src/api/dash-api';

afterEach(() => vi.restoreAllMocks());

describe('DashApi.checkIfUsersExist', () => {
    it('passes on what the server says', async () => {
        const get = vi.spyOn(axios, 'get');

        get.mockResolvedValueOnce({ data: { hasUsers: false } });
        expect(await DashApi.checkIfUsersExist()).toBe(false);
        get.mockResolvedValueOnce({ data: { hasUsers: true } });
        expect(await DashApi.checkIfUsersExist()).toBe(true);
    });

    it('does not offer the setup page when the server cannot tell', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(axios, 'get').mockRejectedValueOnce(new Error('Request failed with status code 500'));

        expect(await DashApi.checkIfUsersExist()).toBe(true);
    });
});
