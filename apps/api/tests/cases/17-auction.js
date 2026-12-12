import { describe } from '../lib/runner.js';
import { req, auth } from '../lib/http.js';
import { assert, assertEq, assertOk } from '../lib/assert.js';
import { adminLogin, customerLogin } from '../lib/auth.js';

describe('拍卖交易查询与核销', ({ it }) => {
  it('PAGE-AUCTION 创建、隔离、状态事件和核销', ['PAGE-AUCTION', 'PAGE-LISTINGS'], async () => {
    const admin = await adminLogin();
    const buyer = await customerLogin('buyer@comprix.local');
    const seller = await customerLogin('seller@comprix.local');
    const platforms = await req('/admin/listing-center/platforms', { headers: auth(admin.token) });
    assertOk(platforms, 'load listing platforms');
    let platform = platforms.json.data[0];
    if (!platform) {
      const createdPlatform = await req('/admin/listing-center/platforms', {
        method: 'POST',
        headers: auth(admin.token),
        body: { name: `Functional auction platform ${Date.now()}`, type: 'auction', active: true },
      });
      assertOk(createdPlatform, 'create listing platform fixture');
      platform = createdPlatform.json.data;
    }
    const customers = await req('/auction/admin/customers', { headers: auth(admin.token) });
    assertOk(customers);
    const providers = await req('/auction/admin/providers', { headers: auth(admin.token) });
    assertOk(providers);
    let provider = providers.json.data[0];
    if (!provider) {
      const createdProvider = await req('/admin/suppliers', {
        method: 'POST',
        headers: auth(admin.token),
        body: { name: `Functional auction supplier ${Date.now()}` },
      });
      assertOk(createdProvider, 'create auction supplier fixture');
      provider = createdProvider.json.data;
    }

    const created = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: {
        customer_user_id: buyer.user.id,
        provider_id: provider.id,
        listing_platform_id: platform.id,
        source: 'jd',
        title: `functional auction ${Date.now()}`,
        dcu_amount: 100,
        start_price: 10,
      },
    });
    assertOk(created, 'create auction deal');
    const dealId = created.json.data.id;
    assertEq(created.json.data.status, '待开拍');
    assertEq(created.json.data.listing_platform.name, platform.name);
    const filteredDeals = await req(`/auction/deals?listing_platform_id=${platform.id}`, {
      headers: auth(admin.token),
    });
    assertOk(filteredDeals);
    const listedCreatedDeal = filteredDeals.json.data.find((deal) => deal.id === dealId);
    assert(listedCreatedDeal, 'filter deals by listing platform');
    assertEq(
      new Date(listedCreatedDeal.status_changed_at).getTime(),
      new Date(created.json.data.events.find((event) => event.to_status === '待开拍').occurred_at).getTime(),
    );
    const selectedStatus = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: { title: `selected initial status ${Date.now()}`, status: '竞价中' },
    });
    assertOk(selectedStatus, 'create auction deal with selected initial status');
    assertEq(selectedStatus.json.data.status, '待开拍');
    assert(
      selectedStatus.json.data.events.some((event) => event.to_status === '待开拍'),
      'creation event records default initial status',
    );

    const unassigned = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: { source: 'jd', title: `unassigned auction ${Date.now()}` },
    });
    assertOk(unassigned, 'create auction deal without customer or provider');
    assertEq(unassigned.json.data.customer_user_id, null);
    assertEq(unassigned.json.data.provider_id, null);
    assertEq(unassigned.json.data.status, '待开拍');

    const invalidInitialStatus = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: { title: `invalid initial status ${Date.now()}`, status: '已结算' },
    });
    assertOk(invalidInitialStatus, 'create ignores client-provided initial status and uses default');
    assertEq(invalidInitialStatus.json.data.status, '待开拍');

    const buyerDeals = await req('/auction/deals', { headers: auth(buyer.token) });
    assertOk(buyerDeals);
    assert(buyerDeals.json.data.some((deal) => deal.id === dealId), 'assigned customer sees deal');
    assert(!buyerDeals.json.data.some((deal) => deal.id === unassigned.json.data.id), 'unassigned deal is hidden from customers');
    const customerListings = await req('/auction/listings', { headers: auth(buyer.token) });
    assertOk(customerListings);
    const customerListing = customerListings.json.data.find((deal) => deal.id === dealId);
    assert(customerListing, 'customer listing reads assigned auction deal');
    assertEq(customerListing.title, created.json.data.title);
    assertEq(customerListing.listing_platform.name, platform.name);
    assertEq(customerListing.customer_user_id, undefined, 'customer listing omits ownership fields');
    assertEq(customerListing.provider_id, undefined, 'customer listing omits provider relation fields');
    assertEq(customerListing.note, undefined, 'customer listing omits internal notes');
    assert(customerListings.json.data.some((deal) => deal.id === unassigned.json.data.id), 'customer listing includes unassigned public deals');
    const sellerDeals = await req('/auction/deals', { headers: auth(seller.token) });
    assertOk(sellerDeals);
    assert(!sellerDeals.json.data.some((deal) => deal.id === dealId), 'my transactions hides another customer deal');
    assert(!sellerDeals.json.data.some((deal) => deal.id === unassigned.json.data.id), 'my transactions hides unassigned deals');
    const sellerListings = await req('/auction/listings', { headers: auth(seller.token) });
    assertOk(sellerListings);
    assert(sellerListings.json.data.some((deal) => deal.id === dealId), 'listing includes another customer public deal');
    assert(sellerListings.json.data.some((deal) => deal.id === unassigned.json.data.id), 'listing includes unassigned public deal');
    const cancelled = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: { customer_user_id: buyer.user.id, source: 'jd', title: `cancelled auction ${Date.now()}` },
    });
    assertOk(cancelled, 'create assigned deal for cancelled listing check');
    const cancelledStatus = await req(`/auction/deals/${cancelled.json.data.id}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '已取消', version: 0, remark: '功能测试取消' },
    });
    assertOk(cancelledStatus, 'cancel assigned deal');
    const refreshedCustomerListings = await req('/auction/listings', { headers: auth(buyer.token) });
    assertOk(refreshedCustomerListings);
    assert(!refreshedCustomerListings.json.data.some((deal) => deal.id === cancelled.json.data.id), 'customer listing excludes cancelled deals');
    const sellerDeal = await req(`/auction/deals/${dealId}`, { headers: auth(seller.token) });
    assert(!sellerDeal.ok, 'unassigned customer cannot read deal');

    const becameBidding = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '竞价中', version: 0 },
    });
    assertOk(becameBidding);
    const invalidTransition = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '已成交', version: 1 },
    });
    assert(!invalidTransition.ok, 'transition requires deal price and date');
    const detail = await req(`/auction/deals/${dealId}`, { headers: auth(admin.token) });
    assertOk(detail);
    assert(detail.json.data.events.some((event) => event.to_status === '竞价中'), 'timeline stores transition');
    const transitionedDeals = await req('/auction/deals', { headers: auth(admin.token) });
    assertOk(transitionedDeals);
    const listedTransitionedDeal = transitionedDeals.json.data.find((deal) => deal.id === dealId);
    assertEq(
      new Date(listedTransitionedDeal.status_changed_at).getTime(),
      new Date(detail.json.data.events.find((event) => event.to_status === '竞价中').occurred_at).getTime(),
    );

    const missingOutbidReason = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '流拍', version: 1 },
    });
    assert(!missingOutbidReason.ok, 'outbid transition requires a reason');
    const becameOutbid = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '流拍', version: 1, remark: '竞价未达到保留价' },
    });
    assertOk(becameOutbid, 'outbid transition with reason');
    const noRefundFromOutbid = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '已退款', version: 2, remark: '不允许从流拍状态退款' },
    });
    assert(!noRefundFromOutbid.ok, 'refund is not allowed from outbid terminal state');

    const disputeDeal = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: {
        customer_user_id: buyer.user.id,
        provider_id: provider.id,
        source: 'jd',
        title: `dispute resolution ${Date.now()}`,
      },
    });
    assertOk(disputeDeal, 'create deal for dispute resolution');
    const disputeDealId = disputeDeal.json.data.id;
    const disputeDealBidding = await req(`/auction/deals/${disputeDealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '竞价中', version: 0 },
    });
    assertOk(disputeDealBidding);
    const disputeDealSold = await req(`/auction/deals/${disputeDealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: {
        to_status: '已成交',
        version: 1,
        deal_price: 100,
        deal_at: '2026-01-01T00:00:00',
        customer_user_id: buyer.user.id,
        provider_id: provider.id,
      },
    });
    assertOk(disputeDealSold);
    const disputeDealDisputed = await req(`/auction/deals/${disputeDealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '争议', version: 2, remark: '功能测试争议' },
    });
    assertOk(disputeDealDisputed);
    const disputeDealRefunded = await req(`/auction/deals/${disputeDealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: '已退款', version: 3, remark: '功能测试退款' },
    });
    assertOk(disputeDealRefunded, 'refund is allowed when resolving dispute');
    assertEq(disputeDealRefunded.json.data.status, '已退款');

    const customerDetail = await req(`/auction/deals/${dealId}`, { headers: auth(buyer.token) });
    assertOk(customerDetail);
    assertEq(customerDetail.json.data.note, undefined);
    const customerTimeline = customerDetail.json.data.events;
    assert(customerTimeline.some((event) => event.to_status === '竞价中'), 'customer timeline includes non-public status transitions');
    const customerOutbidEvent = customerTimeline.find((event) => event.to_status === '流拍');
    assert(customerOutbidEvent, 'customer timeline includes outbid status');
    assertEq(customerOutbidEvent.remark, null, 'customer timeline hides internal transition remarks');
    assertEq(customerOutbidEvent.customer_visible_remark, undefined, 'customer timeline omits raw public-remark field');
    assertEq(customerOutbidEvent.operator_id, undefined, 'customer timeline omits operator identifiers');
    const customerEvents = await req(`/auction/deals/${dealId}/events`, { headers: auth(buyer.token) });
    assertOk(customerEvents);
    assert(customerEvents.json.data.some((event) => event.to_status === '竞价中'), 'customer event endpoint includes status transitions');
  });
});
