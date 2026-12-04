import { describe } from '../lib/runner.js';
import { req } from '../lib/http.js';
import { assert, assertOk } from '../lib/assert.js';
import { adminLogin, auth } from '../lib/auth.js';

describe('V3 客户 SKU / 参考价接口', ({ it }) => {
  it('询价可用参考价含涨跌字段', ['V3-A-MARKET'], async () => {
    const r = await req('/customer/reference-prices');
    assertOk(r);
    assert(r.json.data.length > 0, 'has rows');
    const row = r.json.data[0];
    assert('change_pct' in row, 'change_pct');
    assert('change_label' in row, 'change_label');
    assert(!/^SKU-T-/i.test(row.name || ''), 'no test name on front');
  });

  it('客户 SKU 列表过滤测试及非公开标的', ['V3-A-MARKET'], async () => {
    const { token } = await adminLogin();
    const hiddenName = `Hidden-SKU-${Date.now()}`;
    const created = await req('/admin/skus', {
      method: 'POST',
      headers: auth(token),
      body: {
        name: hiddenName,
        type: 'gpu',
        unit: '小时',
        status: 'active',
        is_public: false,
        is_hot: true,
      },
    });
    assertOk(created);
    const id = created.json.data.id;

    const list = await req('/customer/skus');
    assertOk(list);
    assert(!list.json.data.some((s) => s.id === id), 'hidden not listed');
    assert(list.json.data.every((s) => !/^SKU-T-/i.test(s.name)), 'no SKU-T');

    const testSku = await req('/admin/skus', {
      method: 'POST',
      headers: auth(token),
      body: {
        name: `SKU-T-${Date.now()}`,
        type: 'gpu',
        unit: '小时',
        status: 'active',
        is_public: true,
      },
    });
    assertOk(testSku);
    const front = await req('/customer/skus');
    assert(!front.json.data.some((s) => s.id === testSku.json.data.id), 'SKU-T filtered');
  });
});
