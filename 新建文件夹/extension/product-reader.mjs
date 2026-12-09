// This function is serialized by chrome.scripting; keep every DOM helper inside it.
export function extractProduct() {
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const text = (selector, root = document) => clean(root.querySelector(selector)?.textContent);
  const visible = element => !!element && !!element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const firstVisible = (selector, root) => [...root.querySelectorAll(selector)].find(visible);
  const title = text('#productTitle');
  const popover = document.querySelector('#acrPopover');
  const countNode=firstVisible('#acrCustomerReviewText',document) || firstVisible('#customerReviews [data-hook="total-review-count"], #reviewsMedley [data-hook="total-review-count"]',document);
  let noReviewsText='';
  if(!clean(countNode?.textContent)) {
    const scopes=[...document.querySelectorAll('#averageCustomerReviews,#averageCustomerReviews_feature_div,#customerReviews,#reviewsMedley,#cm_cr_dp_d_rating_histogram')];
    for(const scope of scopes) {
      const line=String(scope.innerText || '').split(/\n/).map(clean).find(value=>/^(?:no customer reviews|no reviews yet|暂无(?:买家)?评论|尚无(?:买家)?评论|目前没有客户评论)[.!。]?$/i.test(value));
      if(line){noReviewsText=line;break;}
    }
  }
  const box = firstVisible('#desktop_buybox, #buybox, #mobile_buybox, #buybox_feature_div', document);
  let offer = {status:'unknown', priceText:'', currencyHint:'', seller:'', sellerUrl:'', source:'', note:'未找到当前商品的购物车区域'};
  if (box) {
    const active = firstVisible('.a-accordion-active',box) || box;
    const purchase = [...active.querySelectorAll('#add-to-cart-button, #buy-now-button, [name="submit.add-to-cart"], [name="submit.buy-now"]')]
      .find(element => visible(element) && !element.disabled);
    const availability = text('#availability',box) || text('#outOfStock',box);
    const buyingChoices = firstVisible('#buybox-see-all-buying-choices, #buybox-see-all-buying-choices-announce',box);
    if (!purchase && (/currently (?:unavailable|not available)|temporarily out of stock|no featured offers|目前无货|暂时无货|暫時無貨|目前無貨|无法购买|無法購買/i.test(availability + ' ' + clean(box.innerText)) || buyingChoices)) {
      offer = {...offer,status:'unavailable',source:`#${box.id}`,note:'当前页面没有可直接购买的购物车报价'};
    } else {
      let priceText = '', priceSource = '';
      for (const selector of ['.a-price.priceToPay','.a-price.apexPriceToPay','.a-price:not(.a-text-price)']) {
        const price = [...active.querySelectorAll(selector)].find(element => visible(element)
          && !element.closest('.a-text-price, #sns-base-price, #usedBuySection, #olp_feature_div, #alternativeOfferEligibilityMessaging_feature_div'));
        if (price) {
          priceText = text('.a-offscreen',price);
          if (!priceText) {
            const symbol=text('.a-price-symbol',price), whole=text('.a-price-whole',price).replace(/[.,]$/,''), fraction=text('.a-price-fraction',price);
            if (symbol && /^\d[\d,]*$/.test(whole)) priceText = `${symbol}${whole}${fraction ? '.'+fraction : ''}`;
          }
          if (priceText) {priceSource=selector;break;}
        }
      }
      if (!priceText) {
        const legacy = firstVisible('#price_inside_buybox, #newBuyBoxPrice, #buybox-price',active);
        if (legacy) {priceText=clean(legacy.textContent);priceSource=`#${legacy.id}`;}
      }
      const sellerScope=active.querySelector('#sellerProfileTriggerId, #merchantInfoFeature_feature_div, #tabular-buybox, #merchant-info') ? active : box;
      const sellerNode = firstVisible('#sellerProfileTriggerId',sellerScope)
        || [...sellerScope.querySelectorAll('#merchantInfoFeature_feature_div .offer-display-feature-text-message, #merchantInfoFeature_feature_div a')]
          .find(element=>visible(element) && !/^(?:sold by|ships from|销售方|发货方)$/i.test(clean(element.textContent)));
      let seller=clean(sellerNode?.textContent), sellerUrl=sellerNode?.closest('a')?.href || '';
      if (!seller) {
        const tabular = sellerScope.querySelector('#tabular-buybox');
        const row = tabular && [...tabular.querySelectorAll('[tabular-attribute-name]')]
          .find(element => /^(?:sold by|销售方|售卖方|賣家|卖家)$/i.test(clean(element.getAttribute('tabular-attribute-name'))));
        if (row) {seller=text('.tabular-buybox-text',row) || clean(row.textContent).replace(/^(?:sold by|销售方|售卖方|賣家|卖家)\s*/i,'');sellerUrl=row.querySelector('a')?.href || '';}
      }
      if (!seller) {
        const legacy = text('#merchant-info',sellerScope);
        seller = clean(legacy.match(/(?:ships from and sold by|sold by)\s+(.+?)(?:\s+and (?:fulfilled|ships)|[.]\s|$)/i)?.[1]).replace(/\.$/,'');
      }
      if (!seller) {
        // Some retail buyboxes have plain-text Sold by rows without an anchor.
        const lines = String(box.innerText || '').split(/\n/).map(clean).filter(Boolean);
        const index=lines.findIndex(line=>/^(?:sold by|销售方|售卖方|卖家|賣家)$/i.test(line));
        if (index >= 0 && lines[index+1] && !/^(?:returns|payment|ships from|退货|付款)$/i.test(lines[index+1])) seller=lines[index+1];
      }
      const currencyHint=text('#icp-touch-link-cop') || text('#icp-currency-dropdown-selected-item-prompt');
      offer={status:purchase ? 'available' : 'unknown',priceText,currencyHint,seller,sellerUrl,source:`#${box.id} ${priceSource}`,
        note:purchase ? '' : '未确认可直接购买的购物车报价'};
    }
  }
  return {
    asin:location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase() || '',
    selectedAsin:document.querySelector('input#ASIN')?.value?.toUpperCase() || '',
    title,url:location.href,readyState:document.readyState,documentTime:performance.timeOrigin,
    ratingText:popover?.getAttribute('title') || text('#acrPopover .a-icon-alt') || text('#averageCustomerReviews .a-icon-alt'),
    countText:clean(countNode?.textContent),noReviewsText,countAriaLabel:countNode?.getAttribute('aria-label') || '',offer,
    blocked:!!document.querySelector('#captchacharacters, form[action*="validateCaptcha"]')
      || (!title && /robot check|enter the characters|sign in|sorry, something went wrong/i.test(document.body?.innerText || ''))
  };
}
