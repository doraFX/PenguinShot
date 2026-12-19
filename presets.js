import { resolveLocale, t } from './i18n.js';

export const DEFAULT_SETTINGS = {
  width: 1920,
  height: 1080,
  scale: 2,
  lockStates: true,
  enforceViewport: true,
  keepAttached: false,
  format: 'png',
  mobilePreset: false,
  language: 'auto',
  customPresets: []
};

export function normalizeSettings(patch, { strict = false, locale = null } = {}) {
  const result = { ...patch };
  const activeLocale = resolveLocale(locale || result.language);
  for (const key of ['width', 'height', 'scale']) {
    if (!(key in result)) continue;
    const value = result[key] === '' ? DEFAULT_SETTINGS[key] : Number(result[key]);
    const [min, max] = key === 'scale' ? [0.1, 16] : [100, 7680];
    if (strict && (!Number.isFinite(value) || value < min || value > max)) {
      throw new RangeError(t(activeLocale, key === 'scale' ? 'errScaleRange' : 'errDimRange'));
    }
    if (!Number.isFinite(value) || value <= 0) {
      result[key] = DEFAULT_SETTINGS[key];
    } else {
      result[key] = Math.min(max, Math.max(min, key === 'scale' ? value : Math.round(value)));
    }
  }
  return result;
}

export const SCALE_PRESETS = [0.5, 1, 2, 4];

export const VIEWPORT_PRESET_GROUPS = [
  {
    id: 'ratio',
    label: '常用比例',
    items: [
      { label: '16:9', sub: '1920×1080', width: 1920, height: 1080, mobile: false },
      { label: '9:16', sub: '1080×1920', width: 1080, height: 1920, mobile: false },
      { label: '4:3', sub: '1600×1200', width: 1600, height: 1200, mobile: false },
      { label: '3:4', sub: '1200×1600', width: 1200, height: 1600, mobile: false },
      { label: '1:1', sub: '1080×1080', width: 1080, height: 1080, mobile: false },
      { label: '16:10', sub: '1440×900', width: 1440, height: 900, mobile: false }
    ]
  },
  {
    id: 'desktop',
    label: '桌面',
    items: [
      { label: 'HD', sub: '1280×720', width: 1280, height: 720, mobile: false },
      { label: 'MacBook', sub: '1440×900', width: 1440, height: 900, mobile: false },
      { label: 'FHD', sub: '1920×1080', width: 1920, height: 1080, mobile: false },
      { label: '2K', sub: '2560×1440', width: 2560, height: 1440, mobile: false },
      { label: '1366', sub: '1366×768', width: 1366, height: 768, mobile: false },
      { label: 'iPad', sub: '1024×768', width: 1024, height: 768, mobile: false }
    ]
  },
  {
    id: 'iphone',
    label: 'iPhone',
    items: [
      { label: 'SE', sub: '375×667', width: 375, height: 667, mobile: true },
      { label: '14 / 15', sub: '390×844', width: 390, height: 844, mobile: true },
      { label: '15 / 16 Pro', sub: '393×852', width: 393, height: 852, mobile: true },
      { label: '14 Plus', sub: '428×926', width: 428, height: 926, mobile: true },
      { label: '15 Pro Max', sub: '430×932', width: 430, height: 932, mobile: true },
      { label: '16 Pro Max', sub: '440×956', width: 440, height: 956, mobile: true }
    ]
  }
];
