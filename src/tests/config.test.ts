/*
 * Tests of the backend addresses (src/config.ts).
 * Run: npm run test:config
 */

import * as assert from 'assert';
import { BACKEND_URL, Config, toCurrentBackend, updateConfig } from '../config';

describe('backend addresses', () => {
	it('services of the backend server use BACKEND_URL and service names', () => {
		assert.strictEqual(BACKEND_URL, 'https://cloud.quantag-it.com:444');
		for (const [key, url] of Object.entries(Config)) {
			assert.ok(!url.includes('cryspprod3.quantag-it.com'), `${key}: ${url}`);
			if (url.startsWith(BACKEND_URL)) {
				assert.ok(!/:444\/api\d/.test(url), `${key} still uses an /apiN path: ${url}`);
			}
		}
		assert.strictEqual(Config['submit.files'], `${BACKEND_URL}/files/public/submitFiles`);
		assert.strictEqual(Config['auth.check'], `${BACKEND_URL}/auth/check_token_ready`);
		assert.strictEqual(Config['pyzx.render2'], `${BACKEND_URL}/pyzx/rend`);
		assert.strictEqual(Config['cudaq.run'], `${BACKEND_URL}/cudaq/cudaq/run`);
		assert.strictEqual(Config['qec.transform'], `${BACKEND_URL}/qec/qec_transform`);
	});

	it('old backend addresses become the new server and service names, others stay', () => {
		const old = 'https://cryspprod3.quantag-it.com:444';
		assert.strictEqual(toCurrentBackend(`${old}/api16/optimize`), `${BACKEND_URL}/pyzx/optimize`);
		assert.strictEqual(toCurrentBackend(`${old}/api2/public/submitFiles`), `${BACKEND_URL}/files/public/submitFiles`);
		assert.strictEqual(toCurrentBackend(`${old}/api10/check_token_ready?login_token=x`), `${BACKEND_URL}/auth/check_token_ready?login_token=x`);
		assert.strictEqual(toCurrentBackend(`${old}/api22`), `${BACKEND_URL}/qec`);
		// /api2 is not a prefix of /api22
		assert.strictEqual(toCurrentBackend(`${old}/api22/qec_transform`), `${BACKEND_URL}/qec/qec_transform`);
		assert.strictEqual(toCurrentBackend('https://cryspprod2.quantag-it.com:4043/api2/run'), 'https://cryspprod2.quantag-it.com:4043/api2/run');
		assert.strictEqual(toCurrentBackend('https://quantum.quantag-it.com/api5/get_config'), 'https://quantum.quantag-it.com/api5/get_config');
		assert.strictEqual(toCurrentBackend('https://cryspprod3.quantag-it.com:4444/api2/x'), 'https://cryspprod3.quantag-it.com:4444/api2/x');
	});

	it('the config sent after login (get_config) cannot point uploads back to the old server', () => {
		updateConfig({
			'submit.files': 'https://cryspprod3.quantag-it.com:444/api2/public/submitFiles',
			'zi.run': 'https://cryspprod2.quantag-it.com:4043/api2/run',
		});
		assert.strictEqual(Config['submit.files'], `${BACKEND_URL}/files/public/submitFiles`);
		assert.strictEqual(Config['zi.run'], 'https://cryspprod2.quantag-it.com:4043/api2/run');
	});
});
