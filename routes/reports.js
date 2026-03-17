const express = require('express');
const router = express.Router();
const DailyClickSummary = require('../models/DailyClickSummary');
const ShortCode = require('../models/ShortCode');
const Click = require('../models/Click');
const Url = require('../models/Url');
const { success, error } = require('../utils/response');

// GET /api/reports/:shortCode — daily click trend (fast, from DailyClickSummary)
router.get('/:shortCode', async (req, res) => {
  const { shortCode } = req.params;
  const { from, to } = req.query;

  try {
    const sc = await ShortCode.findOne({ code: shortCode }).lean();
    if (!sc) return error(res, 'Short code not found', 404);

    const match = { shortCodeId: sc._id };
    if (from || to) {
      match.date = {};
      if (from) match.date.$gte = from;
      if (to) match.date.$lte = to;
    }

    const data = await DailyClickSummary.find(match)
      .sort({ date: 1 })
      .lean();

    const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

    return success(res, 'Daily report fetched successfully', {
      shortCode: sc.code,
      shortUrl: sc.shortUrl || `${baseUrl}/${sc.code}`,
      urlId: sc.urlId,
      daily: data.map(d => ({ date: d.date, totalClicks: d.totalClicks }))
    });
  } catch (err) {
    console.error('Reports error:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/reports/:shortCode/breakdown — detailed breakdown from raw Clicks
router.get('/:shortCode/breakdown', async (req, res) => {
  const { shortCode } = req.params;

  try {
    const sc = await ShortCode.findOne({ code: shortCode }).lean();
    if (!sc) return error(res, 'Short code not found', 404);

    const [byDevice, byCountry, byReferrer] = await Promise.all([
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$deviceType', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$country', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$referrer', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ])
    ]);

    const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

    return success(res, 'Breakdown fetched successfully', {
      shortCode: sc.code,
      shortUrl: sc.shortUrl || `${baseUrl}/${sc.code}`,
      devices: byDevice.map(d => ({ deviceType: d._id, count: d.count })),
      countries: byCountry.map(c => ({ country: c._id, count: c.count })),
      referrers: byReferrer.map(r => ({ referrer: r._id, count: r.count }))
    });
  } catch (err) {
    console.error('Reports breakdown error:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/reports/owner/:ownerUserId — comprehensive report across all owner's URLs
router.get('/owner/:ownerUserId', async (req, res) => {
  const { ownerUserId } = req.params;
  const { from, to } = req.query;

  try {
    const urls = await Url.find({ ownerUserId }).lean();
    if (!urls.length) {
      return success(res, 'Owner report fetched successfully', {
        totalUrls: 0,
        totalShortCodes: 0,
        totalClicks: 0,
        uniqueIPs: 0,
        daily: [],
        topDevices: [],
        topCountries: [],
        topBrowsers: [],
        topReferrers: [],
        urlBreakdown: []
      });
    }

    const urlIds = urls.map(u => u._id);
    const codes = await ShortCode.find({ urlId: { $in: urlIds } }).lean();
    const codeIds = codes.map(c => c._id);

    // Build code lookup: codeId -> { code, urlId }
    const codeLookup = {};
    for (const c of codes) {
      codeLookup[c._id.toString()] = c;
    }

    // Build url lookup: urlId -> url
    const urlLookup = {};
    for (const u of urls) {
      urlLookup[u._id.toString()] = u;
    }

    // Daily trend from DailyClickSummary — per short code, not combined
    const dailyMatch = { shortCodeId: { $in: codeIds } };
    if (from || to) {
      dailyMatch.date = {};
      if (from) dailyMatch.date.$gte = from;
      if (to) dailyMatch.date.$lte = to;
    }

    const [daily, summary, topDevices, topCountries, topBrowsers, topReferrers, perCode] = await Promise.all([
      DailyClickSummary.aggregate([
        { $match: dailyMatch },
        { $group: { _id: '$date', totalClicks: { $sum: '$totalClicks' } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, date: '$_id', totalClicks: 1 } }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: { $in: codeIds } } },
        {
          $group: {
            _id: null,
            totalClicks: { $sum: 1 },
            uniqueIPs: { $addToSet: '$ip' }
          }
        }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: { $in: codeIds } } },
        { $group: { _id: '$deviceType', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: { $in: codeIds } } },
        { $group: { _id: '$country', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: { $in: codeIds } } },
        { $group: { _id: '$browser', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: { $in: codeIds } } },
        { $group: { _id: '$referrer', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: { $in: codeIds } } },
        { $group: { _id: '$shortCodeId', totalClicks: { $sum: 1 } } },
        { $sort: { totalClicks: -1 } }
      ])
    ]);

    const s = summary[0] || { totalClicks: 0, uniqueIPs: [] };

    const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

    const urlBreakdown = perCode.map(pc => {
      const codeDoc = codeLookup[pc._id.toString()];
      const urlDoc = codeDoc ? urlLookup[codeDoc.urlId.toString()] : null;
      return {
        shortCode: codeDoc?.code || pc._id,
        shortUrl: codeDoc?.shortUrl || `${baseUrl}/${codeDoc?.code || pc._id}`,
        shortCodeTitle: codeDoc?.title || null,
        urlName: urlDoc?.name || null,
        originalUrl: urlDoc?.originalUrl || null,
        totalClicks: pc.totalClicks
      };
    });

    return success(res, 'Owner report fetched successfully', {
      totalUrls: urls.length,
      totalShortCodes: codes.length,
      totalClicks: s.totalClicks,
      uniqueIPs: s.uniqueIPs.length,
      daily,
      topDevices: topDevices.map(d => ({ deviceType: d._id, count: d.count })),
      topCountries: topCountries.map(c => ({ country: c._id, count: c.count })),
      topBrowsers: topBrowsers.map(b => ({ browser: b._id, count: b.count })),
      topReferrers: topReferrers.map(r => ({ referrer: r._id, count: r.count })),
      urlBreakdown
    });
  } catch (err) {
    console.error('Reports owner error:', err);
    return error(res, 'Internal server error');
  }
});

module.exports = router;
