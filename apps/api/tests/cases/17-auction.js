import { describe } from '../lib/runner.js';
import { req, auth } from '../lib/http.js';
import { assert, assertEq, assertOk } from '../lib/assert.js';
import { adminLogin, customerLogin } from '../lib/auth.js';

describe('拍卖交易查询与核销', ({ it }) => {
  /** 后端 validateListingRequiredFields 要求 11 个标的信息字段，缺一不可 */
  function listingBody(title, extra = {}) {
    return {
      source: 'jd',
      source_auction_id: `JD-${Date.now()}`,
      source_url: `https://paimai.jd.com/${Date.now()}`,
      title,
      auction_method: '总价拍卖',
      usage_period_months: 12,
      dcu_amount: 100,
      start_price: 10,
      deposit: 1,
      auction_start_at: '2026-12-01T10:00:00.000Z',
      auction_end_at: '2026-12-02T10:00:00.000Z',
      ...extra,
    };
  }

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
      body: listingBody(`functional auction ${Date.now()}`, {
        customer_user_id: buyer.user.id,
        provider_id: provider.id,
        listing_platform_id: platform.id,
      }),
    });
    assertOk(created, 'create auction deal');
    const dealId = created.json.data.id;
    assertEq(created.json.data.status, 'pending_auction');
    assertEq(created.json.data.listing_platform.name, platform.name);
    const filteredDeals = await req(`/auction/deals?listing_platform_id=${platform.id}`, {
      headers: auth(admin.token),
    });
    assertOk(filteredDeals);
    const listedCreatedDeal = filteredDeals.json.data.find((deal) => deal.id === dealId);
    assert(listedCreatedDeal, 'filter deals by listing platform');
    assertEq(
      new Date(listedCreatedDeal.status_changed_at).getTime(),
      new Date(created.json.data.events.find((event) => event.to_status === 'pending_auction').occurred_at).getTime(),
    );
    const selectedStatus = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: listingBody(`selected initial status ${Date.now()}`, {
        listing_platform_id: platform.id,
        status: 'bidding',
      }),
    });
    assertOk(selectedStatus, 'create auction deal with selected initial status');
    assertEq(selectedStatus.json.data.status, 'pending_auction');
    assert(
      selectedStatus.json.data.events.some((event) => event.to_status === 'pending_auction'),
      'creation event records default initial status',
    );

    const unassigned = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: listingBody(`unassigned auction ${Date.now()}`, { listing_platform_id: platform.id }),
    });
    assertOk(unassigned, 'create auction deal without customer or provider');
    assertEq(unassigned.json.data.customer_user_id, null);
    assertEq(unassigned.json.data.provider_id, null);
    assertEq(unassigned.json.data.status, 'pending_auction');

    const invalidInitialStatus = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: listingBody(`invalid initial status ${Date.now()}`, {
        listing_platform_id: platform.id,
        status: 'settled',
      }),
    });
    assertOk(invalidInitialStatus, 'create ignores client-provided initial status and uses default');
    assertEq(invalidInitialStatus.json.data.status, 'pending_auction');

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
      body: listingBody(`cancelled auction ${Date.now()}`, {
        customer_user_id: buyer.user.id,
        listing_platform_id: platform.id,
      }),
    });
    assertOk(cancelled, 'create assigned deal for cancelled listing check');
    const cancelledStatus = await req(`/auction/deals/${cancelled.json.data.id}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: 'cancelled', version: 0, remark: '功能测试取消' },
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
      body: { to_status: 'bidding', version: 0 },
    });
    assertOk(becameBidding);
    const invalidTransition = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: 'sold', version: 1 },
    });
    assert(!invalidTransition.ok, 'transition requires deal price and date');
    const detail = await req(`/auction/deals/${dealId}`, { headers: auth(admin.token) });
    assertOk(detail);
    assert(detail.json.data.events.some((event) => event.to_status === 'bidding'), 'timeline stores transition');
    const transitionedDeals = await req('/auction/deals', { headers: auth(admin.token) });
    assertOk(transitionedDeals);
    const listedTransitionedDeal = transitionedDeals.json.data.find((deal) => deal.id === dealId);
    assertEq(
      new Date(listedTransitionedDeal.status_changed_at).getTime(),
      new Date(detail.json.data.events.find((event) => event.to_status === 'bidding').occurred_at).getTime(),
    );

    const missingOutbidReason = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: 'unsold', version: 1 },
    });
    assert(!missingOutbidReason.ok, 'outbid transition requires a reason');
    const becameOutbid = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: 'unsold', version: 1, remark: '竞价未达到保留价' },
    });
    assertOk(becameOutbid, 'outbid transition with reason');
    const noRefundFromOutbid = await req(`/auction/deals/${dealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: 'refunded', version: 2, remark: '不允许从流拍状态退款' },
    });
    assert(!noRefundFromOutbid.ok, 'refund is not allowed from outbid terminal state');

    const disputeDeal = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: listingBody(`dispute resolution ${Date.now()}`, {
        customer_user_id: buyer.user.id,
        provider_id: provider.id,
        listing_platform_id: platform.id,
      }),
    });
    assertOk(disputeDeal, 'create deal for dispute resolution');
    const disputeDealId = disputeDeal.json.data.id;
    const disputeDealBidding = await req(`/auction/deals/${disputeDealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: 'bidding', version: 0 },
    });
    assertOk(disputeDealBidding);
    const disputeDealSold = await req(`/auction/deals/${disputeDealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: {
        to_status: 'sold',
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
      body: { to_status: 'disputed', version: 2, remark: '功能测试争议' },
    });
    assertOk(disputeDealDisputed);
    const disputeDealRefunded = await req(`/auction/deals/${disputeDealId}/transition`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { to_status: 'refunded', version: 3, remark: '功能测试退款' },
    });
    assertOk(disputeDealRefunded, 'refund is allowed when resolving dispute');
    assertEq(disputeDealRefunded.json.data.status, 'refunded');

    const customerDetail = await req(`/auction/deals/${dealId}`, { headers: auth(buyer.token) });
    assertOk(customerDetail);
    assertEq(customerDetail.json.data.note, undefined);
    const customerTimeline = customerDetail.json.data.events;
    assert(customerTimeline.some((event) => event.to_status === 'bidding'), 'customer timeline includes non-public status transitions');
    const customerOutbidEvent = customerTimeline.find((event) => event.to_status === 'unsold');
    assert(customerOutbidEvent, 'customer timeline includes outbid status');
    assertEq(customerOutbidEvent.remark, null, 'customer timeline hides internal transition remarks');
    assertEq(customerOutbidEvent.customer_visible_remark, undefined, 'customer timeline omits raw public-remark field');
    assertEq(customerOutbidEvent.operator_id, undefined, 'customer timeline omits operator identifiers');
    const customerEvents = await req(`/auction/deals/${dealId}/events`, { headers: auth(buyer.token) });
    assertOk(customerEvents);
    assert(customerEvents.json.data.some((event) => event.to_status === 'bidding'), 'customer event endpoint includes status transitions');
  });

  it('PAGE-AUCTION-SETTLE 结算只能从已核销推进', ['PAGE-AUCTION'], async () => {
    const admin = await adminLogin();
    const buyer = await customerLogin('buyer@comprix.local');
    const platforms = await req('/admin/listing-center/platforms', { headers: auth(admin.token) });
    assertOk(platforms);
    const providers = await req('/auction/admin/providers', { headers: auth(admin.token) });
    assertOk(providers);

    const draft = await req('/auction/deals', {
      method: 'POST',
      headers: auth(admin.token),
      body: listingBody(`settlement guard ${Date.now()}`, {
        customer_user_id: buyer.user.id,
        provider_id: providers.json.data[0].id,
        listing_platform_id: platforms.json.data[0].id,
      }),
    });
    assertOk(draft, 'create deal in 待开拍');
    const dealId = draft.json.data.id;

    // 早期状态即使有用量，也不允许创建结算单（H-1 回归）
    const usage = await req(`/auction/deals/${dealId}/usages`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { period: '2026-12', provider_dcu: 10, platform_dcu: 10, accepted_dcu: 10 },
    });
    assertOk(usage, 'create usage on draft deal');
    const confirmUsage = await req(`/auction/deals/${dealId}/usages/${usage.json.data.id}/confirm`, {
      method: 'POST', headers: auth(admin.token), body: {},
    });
    assertOk(confirmUsage, 'confirm usage');
    const earlySettlement = await req(`/auction/deals/${dealId}/settlements`, {
      method: 'POST',
      headers: auth(admin.token),
      body: { usage_id: usage.json.data.id, unit_price: 10 },
    });
    assert(!earlySettlement.ok, 'settlement rejected before 已核销');
    const after = await req(`/auction/deals/${dealId}`, { headers: auth(admin.token) });
    assertEq(after.json.data.status, 'pending_auction', 'status unchanged after rejected settlement');
  });
});
