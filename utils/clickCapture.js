const UAParser = require('ua-parser-js');
const geoip = require('geoip-lite');
const Click = require('../models/Click');
const DailyClickSummary = require('../models/DailyClickSummary');

function getDeviceType(ua) {
  const device = ua.getDevice();
  const type = (device.type || '').toLowerCase();
  if (type === 'mobile') return 'mobile';
  if (type === 'tablet') return 'tablet';

  const uaString = ua.getUA().toLowerCase();
  if (/bot|crawl|spider|slurp|facebook|twitter|whatsapp|telegram|preview/i.test(uaString)) {
    return 'bot';
  }

  if (ua.getBrowser().name) return 'desktop';
  return 'unknown';
}

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

function resolveIp(req) {
  let ip = req.ip || req.connection.remoteAddress || '';

  // Strip IPv6-mapped IPv4 prefix (::ffff:192.168.1.1 → 192.168.1.1)
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }

  return ip;
}

function isLocalIp(ip) {
  return ip === '::1' || ip === '127.0.0.1' || ip === 'localhost' || ip === '';
}

function captureClick(req, shortCodeId, urlId) {
  try {
    const ua = new UAParser(req.headers['user-agent'] || '');
    const ip = resolveIp(req);
    const local = isLocalIp(ip);

    const geo = local ? {} : (geoip.lookup(ip) || {});

    const browser = ua.getBrowser();
    const os = ua.getOS();

    // Fire-and-forget: insert raw click
    Click.create({
      shortCodeId,
      ip,
      userAgent: req.headers['user-agent'] || '',
      deviceType: getDeviceType(ua),
      browser: browser.name ? `${browser.name} ${browser.version || ''}`.trim() : 'unknown',
      os: os.name ? `${os.name} ${os.version || ''}`.trim() : 'unknown',
      country: geo.country || (local ? 'LOCAL' : null),
      region: geo.region || (local ? 'LOCAL' : null),
      city: geo.city || (local ? 'localhost' : null),
      referrer: req.headers['referer'] || req.headers['referrer'] || null
    }).catch(err => console.error('Click capture error:', err.message));

    // Fire-and-forget: upsert daily summary
    DailyClickSummary.findOneAndUpdate(
      { shortCodeId, date: getTodayDateString() },
      { $inc: { totalClicks: 1 }, $setOnInsert: { urlId } },
      { upsert: true }
    ).catch(err => console.error('Daily summary upsert error:', err.message));
  } catch (err) {
    console.error('Click capture error:', err.message);
  }
}

module.exports = { captureClick };
