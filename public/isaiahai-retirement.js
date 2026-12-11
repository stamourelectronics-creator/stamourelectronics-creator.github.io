(function () {
  'use strict';
  const RETIRE_AT = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
  const NOTICE_KEY = 'isaiahai_53_retirement_notice_last_shown';
  const NOTICE_INTERVAL = 7 * 24 * 60 * 60 * 1000;
  const FALLBACK_MODEL = 'isaiahai_7_super';
  let cutoffTimer = null;
  let observer = null;

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch { /* storage may be disabled */ }
  }
  function removeLegacyChoices() {
    const desktopPicker = document.getElementById('modelSelect');
    if (desktopPicker && desktopPicker.value === 'isaiah_5_3') {
      desktopPicker.value = FALLBACK_MODEL;
      desktopPicker.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelectorAll('option').forEach(function (option) {
      if (option.value === 'isaiah_5_3' || /IsaiahAI 5\.3 Flash/i.test(option.textContent || '')) option.remove();
    });
    document.querySelectorAll('button').forEach(function (button) {
      const label = (button.textContent || '') + ' ' + (button.getAttribute('title') || '') + ' ' + (button.getAttribute('aria-label') || '');
      if (/5\.3 Flash|toggle 5\.3/i.test(label)) button.remove();
    });
  }
  function retireLegacyModel() {
    let shouldReload = false;
    if (storageGet('isaiah_selected_model') === 'isaiah_5_3') {
      storageSet('isaiah_selected_model', FALLBACK_MODEL);
      shouldReload = true;
    }
    if (storageGet('isaiahai_mobile_model') === 'isaiah_5_3') {
      storageSet('isaiahai_mobile_model', 'isaiahai_7_5_sparkle');
      shouldReload = true;
    }
    removeLegacyChoices();
    if (shouldReload && storageGet('isaiahai_53_retirement_reloaded') !== 'true') {
      storageSet('isaiahai_53_retirement_reloaded', 'true');
      window.location.reload();
      return;
    }
    if (storageGet('isaiahai_53_retirement_reloaded') === 'true') {
      storageSet('isaiahai_53_retirement_reloaded', 'false');
    }
    if (!observer) {
      observer = new MutationObserver(removeLegacyChoices);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  function showNotice() {
    if (document.getElementById('isaiahai-53-retirement-notice')) return;
    const overlay = document.createElement('div');
    overlay.id = 'isaiahai-53-retirement-notice';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'isaiahai-53-retirement-title');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:18px;background:rgba(2,5,12,.76);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);';
    overlay.innerHTML = '<section style="position:relative;width:min(520px,100%);padding:26px;border:1px solid rgba(155,190,255,.26);border-radius:26px;background:linear-gradient(150deg,#141c30,#090d18 72%);color:#f4f7ff;box-shadow:0 28px 100px rgba(0,0,0,.65);font-family:Inter,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;text-align:center;">' +
      '<button type="button" id="isaiahai-53-retirement-close" aria-label="Close notice" style="position:absolute;right:13px;top:13px;width:34px;height:34px;border:1px solid rgba(255,255,255,.16);border-radius:50%;background:#ffffff10;color:#fff;font-size:20px;cursor:pointer;">×</button>' +
      '<img src="/isaiahai-logo.svg" alt="IsaiahAI" style="display:block;width:104px;height:104px;object-fit:contain;margin:2px auto 16px;filter:drop-shadow(0 8px 24px rgba(69,135,255,.28));">' +
      '<div style="font-size:10px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#9bb8ff;margin-bottom:9px;">Model retirement announcement</div>' +
      '<h2 id="isaiahai-53-retirement-title" style="margin:0 0 12px;font-size:clamp(22px,5vw,30px);line-height:1.15;font-weight:750;letter-spacing:-.5px;">IsaiahAI 5.3 Flash is retiring</h2>' +
      '<p style="margin:0 auto 18px;max-width:430px;color:#c2cce0;font-size:14px;line-height:1.65;">On <strong style="color:#fff;">January 1, 2027</strong>, IsaiahAI 5.3 Flash will be removed from the IsaiahAI website, mobile app, and PC app. It is a year-and-a-half-old model that is no longer maintained.</p>' +
      '<p style="margin:0 auto 21px;max-width:430px;color:#96a5c1;font-size:12px;line-height:1.5;">Please switch to a maintained IsaiahAI model before the retirement date.</p>' +
      '<button type="button" id="isaiahai-53-retirement-ack" style="width:100%;padding:13px 18px;border:0;border-radius:14px;background:linear-gradient(135deg,#a8c7ff,#6f95ee);color:#081225;font-size:14px;font-weight:800;cursor:pointer;">Got it</button>' +
    '</section>';
    document.body.appendChild(overlay);
    function close() {
      storageSet(NOTICE_KEY, String(Date.now()));
      overlay.remove();
    }
    overlay.querySelector('#isaiahai-53-retirement-close').addEventListener('click', close);
    overlay.querySelector('#isaiahai-53-retirement-ack').addEventListener('click', close);
    overlay.addEventListener('click', function (event) { if (event.target === overlay) close(); });
  }
  function check() {
    if (Date.now() >= RETIRE_AT) {
      if (cutoffTimer) window.clearInterval(cutoffTimer);
      retireLegacyModel();
      return;
    }
    const lastShown = Number(storageGet(NOTICE_KEY) || 0);
    if (!lastShown || Date.now() - lastShown >= NOTICE_INTERVAL) showNotice();
  }
  function start() {
    check();
    const delay = Math.max(1000, RETIRE_AT - Date.now());
    cutoffTimer = window.setTimeout(function () {
      retireLegacyModel();
      window.setInterval(retireLegacyModel, 1500);
    }, delay);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
