/* =====================================================================
   NEXUS – backgrounds.js
   Custom background images for the welcome banner and the music card.

   HOW IT WORKS
   - Each background is a "slot" ('banner' or 'music'). The same code
     handles both; only the config below differs.
   - With an account, the image is uploaded to /api/background/{slot}, which
     shrinks it and saves a WebP. Its URL comes back in the account data.
   - Browser-only mode (file://): the image is shrunk with <canvas> and
     kept in LocalStorage as a data: URL.
   - The CSS reads the image from a custom property (--bg-image) and puts
     a dark/light overlay on top, so text stays readable on ANY photo.

   Buttons anywhere in the page work through data attributes:
     data-bg-upload="banner"   opens the file picker for that slot
     data-bg-remove="banner"   removes it (hidden while there's no image)
     data-bg-preview="banner"  small preview box (Settings)
   ===================================================================== */

const Backgrounds = (() => {
  const SLOTS = {
    banner: { name: 'Banner', accountKey: 'bannerUrl', localKey: 'localBanner', target: '.card--welcome' },
    music: { name: 'Music', accountKey: 'musicBgUrl', localKey: 'localMusicBg', target: '.card--music' },
  };
  const MAX_BYTES = 10 * 1024 * 1024;
  const TYPES = /^image\/(jpeg|png|webp|gif)$/;
  let input; // one hidden <input type="file"> shared by every upload button

  /** Where the current image for a slot lives (server URL or local data: URL). */
  function urlFor(slot) {
    const cfg = SLOTS[slot];
    return Api.isServer ? Storage.get('account')?.[cfg.accountKey] || null : Storage.get(cfg.localKey, null);
  }

  function apply(slot) {
    const url = urlFor(slot);
    // Make the URL absolute. A relative url() inside a CSS variable is resolved
    // against the STYLESHEET that uses it (css/components.css), not the page,
    // so "uploads/x.webp" would wrongly become "css/uploads/x.webp".
    const value = url ? `url("${new URL(url, location.href).href}")` : '';
    const targets = [...$$(SLOTS[slot].target), ...$$(`[data-bg-preview="${slot}"]`)];
    targets.forEach((el) => {
      el.classList.toggle('has-bg', Boolean(url));
      if (url) el.style.setProperty('--bg-image', value);
      else el.style.removeProperty('--bg-image');
    });
    $$(`[data-bg-remove="${slot}"]`).forEach((btn) => { btn.hidden = !url; });
  }

  /** Wait until the browser has the image, so it appears in one go (no half-drawn flash). */
  function preload(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = img.onerror = () => resolve();
      img.src = url;
    });
  }

  /**
   * Browser-only mode: scale down to fit 1600×1067 and save as JPEG.
   * A phone photo (4000×3000, ~4 MB) becomes ~150–300 KB, small enough
   * for LocalStorage (which only holds about 5 MB in total).
   */
  function shrinkToDataURL(file, maxW = 1600, maxH = 1067) {
    return new Promise((resolve, reject) => {
      const src = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(src);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('That file is not a readable image')); };
      img.src = src;
    });
  }

  function setBusy(slot, busy) {
    $$(`[data-bg-upload="${slot}"]`).forEach((btn) => {
      btn.disabled = busy;
      btn.classList.toggle('is-loading', busy);
    });
  }

  async function upload(slot, file) {
    if (!TYPES.test(file.type)) return toast('Please choose a JPG, PNG, WebP or GIF image', 'error');
    if (file.size > MAX_BYTES) return toast('That image is larger than 10 MB', 'error');

    const cfg = SLOTS[slot];
    setBusy(slot, true);
    try {
      let url;
      if (Api.isServer) {
        const form = new FormData();
        form.append('image', file);
        url = await Api.uploadBackground(slot, form);
        Storage.set('account', { ...Storage.get('account'), [cfg.accountKey]: url });
      } else {
        url = await shrinkToDataURL(file);
        if (!Storage.set(cfg.localKey, url)) throw new Error('browser storage is full – try a smaller image');
      }
      await preload(url);
      apply(slot);
      toast(`${cfg.name} background updated`, 'success');
    } catch (err) {
      toast(`Upload failed: ${err.message}`, 'error');
    } finally {
      setBusy(slot, false);
    }
  }

  async function remove(slot) {
    const cfg = SLOTS[slot];
    try {
      if (Api.isServer) {
        await Api.removeBackground(slot);
        Storage.set('account', { ...Storage.get('account'), [cfg.accountKey]: null });
      } else {
        Storage.remove(cfg.localKey);
      }
      apply(slot);
      toast(`${cfg.name} background removed`, 'info');
    } catch (err) {
      toast(`Could not remove background: ${err.message}`, 'error');
    }
  }

  function init() {
    input = Object.assign(document.createElement('input'), {
      type: 'file',
      accept: 'image/jpeg,image/png,image/webp,image/gif',
      hidden: true,
    });
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = ''; // so choosing the same file again still fires "change"
      if (file && SLOTS[input.dataset.slot]) upload(input.dataset.slot, file);
    });

    // Event delegation: one listener serves every upload/remove button
    document.addEventListener('click', (e) => {
      const up = e.target.closest('[data-bg-upload]');
      if (up) {
        input.dataset.slot = up.dataset.bgUpload;
        input.click();
        return;
      }
      const rm = e.target.closest('[data-bg-remove]');
      if (rm) remove(rm.dataset.bgRemove);
    });

    Object.keys(SLOTS).forEach(apply);
  }

  return { init };
})();

registerModule('backgrounds', Backgrounds);
