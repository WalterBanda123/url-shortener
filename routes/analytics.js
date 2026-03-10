const express = require('express');
const router = express.Router();
const Click = require('../models/Click');
const ShortCode = require('../models/ShortCode');
const Url = require('../models/Url');
const { success, error } = require('../utils/response');

async function resolveShortCode(code) {
  return ShortCode.findOne({ code }).lean();
}

// GET /api/analytics/:shortCode/summary
router.get('/:shortCode/summary', async (req, res) => {
  try {
    const sc = await resolveShortCode(req.params.shortCode);
    if (!sc) return error(res, 'Short code not found', 404);

    const [summary] = await Click.aggregate([
      { $match: { shortCodeId: sc._id } },
      {
        $group: {
          _id: null,
          totalClicks: { $sum: 1 },
          uniqueIPs: { $addToSet: '$ip' },
          firstClick: { $min: '$clickedAt' },
          lastClick: { $max: '$clickedAt' }
        }
      }
    ]);

    if (!summary) {
      return success(res, 'Summary fetched successfully', {
        totalClicks: 0, uniqueIPs: 0, firstClick: null, lastClick: null,
        topDevices: [], topCountries: [], topReferrers: []
      });
    }

    const [topDevices, topCountries, topReferrers] = await Promise.all([
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$deviceType', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$country', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$referrer', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 }
      ])
    ]);

    return success(res, 'Summary fetched successfully', {
      totalClicks: summary.totalClicks,
      uniqueIPs: summary.uniqueIPs.length,
      firstClick: summary.firstClick,
      lastClick: summary.lastClick,
      topDevices: topDevices.map(d => ({ deviceType: d._id, count: d.count })),
      topCountries: topCountries.map(c => ({ country: c._id, count: c.count })),
      topReferrers: topReferrers.map(r => ({ referrer: r._id, count: r.count }))
    });
  } catch (err) {
    console.error('Analytics summary error:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/analytics/:shortCode/timeseries?period=day&from=&to=
router.get('/:shortCode/timeseries', async (req, res) => {
  const { period = 'day', from, to } = req.query;

  const dateFormats = {
    hour: { year: { $year: '$clickedAt' }, month: { $month: '$clickedAt' }, day: { $dayOfMonth: '$clickedAt' }, hour: { $hour: '$clickedAt' } },
    day: { year: { $year: '$clickedAt' }, month: { $month: '$clickedAt' }, day: { $dayOfMonth: '$clickedAt' } },
    week: { year: { $isoWeekYear: '$clickedAt' }, week: { $isoWeek: '$clickedAt' } },
    month: { year: { $year: '$clickedAt' }, month: { $month: '$clickedAt' } }
  };

  if (!dateFormats[period]) {
    return error(res, 'period must be one of: hour, day, week, month', 400);
  }

  try {
    const sc = await resolveShortCode(req.params.shortCode);
    if (!sc) return error(res, 'Short code not found', 404);

    const match = { shortCodeId: sc._id };
    if (from || to) {
      match.clickedAt = {};
      if (from) match.clickedAt.$gte = new Date(from);
      if (to) match.clickedAt.$lte = new Date(to);
    }

    const data = await Click.aggregate([
      { $match: match },
      { $group: { _id: dateFormats[period], count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);

    return success(res, 'Timeseries fetched successfully', {
      period,
      timeseries: data.map(d => ({ bucket: d._id, count: d.count }))
    });
  } catch (err) {
    console.error('Analytics timeseries error:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/analytics/:shortCode/devices
router.get('/:shortCode/devices', async (req, res) => {
  try {
    const sc = await resolveShortCode(req.params.shortCode);
    if (!sc) return error(res, 'Short code not found', 404);

    const [byDevice, byBrowser, byOS] = await Promise.all([
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$deviceType', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$browser', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 }
      ]),
      Click.aggregate([
        { $match: { shortCodeId: sc._id } },
        { $group: { _id: '$os', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 }
      ])
    ]);

    return success(res, 'Devices fetched successfully', {
      deviceTypes: byDevice.map(d => ({ deviceType: d._id, count: d.count })),
      browsers: byBrowser.map(b => ({ browser: b._id, count: b.count })),
      operatingSystems: byOS.map(o => ({ os: o._id, count: o.count }))
    });
  } catch (err) {
    console.error('Analytics devices error:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/analytics/:shortCode/locations?detail=city
router.get('/:shortCode/locations', async (req, res) => {
  const { detail } = req.query;

  try {
    const sc = await resolveShortCode(req.params.shortCode);
    if (!sc) return error(res, 'Short code not found', 404);

    const groupField = detail === 'city'
      ? { country: '$country', region: '$region', city: '$city' }
      : '$country';

    const data = await Click.aggregate([
      { $match: { shortCodeId: sc._id } },
      { $group: { _id: groupField, count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);

    return success(res, 'Locations fetched successfully', {
      detail: detail === 'city' ? 'city' : 'country',
      locations: data.map(d => ({
        ...(typeof d._id === 'object' ? d._id : { country: d._id }),
        count: d.count
      }))
    });
  } catch (err) {
    console.error('Analytics locations error:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/analytics/:shortCode/referrers
router.get('/:shortCode/referrers', async (req, res) => {
  try {
    const sc = await resolveShortCode(req.params.shortCode);
    if (!sc) return error(res, 'Short code not found', 404);

    const data = await Click.aggregate([
      { $match: { shortCodeId: sc._id } },
      { $group: { _id: '$referrer', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);

    return success(res, 'Referrers fetched successfully', {
      referrers: data.map(r => ({ referrer: r._id, count: r.count }))
    });
  } catch (err) {
    console.error('Analytics referrers error:', err);
    return error(res, 'Internal server error');
  }
});

module.exports = router;
