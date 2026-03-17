const express = require('express');
const { nanoid } = require('nanoid');
const router = express.Router();
const Url = require('../models/Url');
const ShortCode = require('../models/ShortCode');
const redisClient = require('../config/redis');
const { success, error } = require('../utils/response');

// POST /api/urls — create a URL
router.post('/', async (req, res) => {
  const { originalUrl, name, campaignId, ownerUserId } = req.body;

  if (!originalUrl || typeof originalUrl !== 'string') {
    return error(res, 'originalUrl is required and must be a string', 400);
  }

  try {
    new URL(originalUrl);
  } catch (err) {
    return error(res, 'Invalid URL', 400);
  }

  if (ownerUserId !== undefined) {
    if (typeof ownerUserId !== 'string' || !/^[A-Za-z0-9_-]{3,50}$/.test(ownerUserId)) {
      return error(res, 'ownerUserId must be 3-50 chars; letters, numbers, underscore or hyphen only', 400);
    }
  }

  try {
    const url = await Url.create({ originalUrl, name, campaignId, ownerUserId });
    return success(res, 'URL created successfully', { url }, 201);
  } catch (err) {
    console.error('Error creating URL:', err);
    return error(res, 'Internal server error');
  }
});

// POST /api/urls/codes — create a short code for a URL
router.post('/codes', async (req, res) => {
  const { urlId, title, customCode } = req.body;
  const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

  if (!urlId) {
    return error(res, 'urlId is required', 400);
  }

  if (customCode !== undefined) {
    if (typeof customCode !== 'string' || !/^[A-Za-z0-9_-]{3,30}$/.test(customCode)) {
      return error(res, 'customCode must be 3-30 chars; letters, numbers, underscore or hyphen only', 400);
    }

    const existing = await ShortCode.findOne({ code: customCode });
    if (existing) {
      return error(res, 'This custom code is already taken', 409);
    }
  }

  try {
    const url = await Url.findById(urlId);
    if (!url) return error(res, 'URL not found', 404);

    const code = customCode || nanoid(10);
    const shortUrl = `${baseUrl}/${code}`;
    const shortCode = await ShortCode.create({ code, urlId: url._id, title, shortUrl });

    await redisClient.set(code, url.originalUrl, { EX: 3600 });

    return success(res, 'Short code created successfully', {
      shortCode: shortCode.code,
      shortUrl: shortCode.shortUrl,
      title: shortCode.title || null,
      urlId: url._id
    }, 201);
  } catch (err) {
    console.error('Error creating short code:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/urls/:id — get a URL with all its short codes
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const url = await Url.findById(id).lean();
    if (!url) return error(res, 'URL not found', 404);

    const codes = await ShortCode.find({ urlId: id }).lean();
    return success(res, 'URL fetched successfully', { url, codes });
  } catch (err) {
    console.error('Error fetching URL:', err);
    return error(res, 'Internal server error');
  }
});

// PUT /api/urls/:id — update URL metadata
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, campaignId } = req.body;

  try {
    const update = {};
    if (name !== undefined) update.name = name;
    if (campaignId !== undefined) update.campaignId = campaignId;

    const url = await Url.findByIdAndUpdate(id, update, { new: true, lean: true });
    if (!url) return error(res, 'URL not found', 404);

    return success(res, 'URL updated successfully', { url });
  } catch (err) {
    console.error('Error updating URL:', err);
    return error(res, 'Internal server error');
  }
});

// GET /api/urls/owner/:ownerUserId/links — get all URLs + codes for an owner
router.get('/owner/:ownerUserId/links', async (req, res) => {
  const { ownerUserId } = req.params;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  try {
    const total = await Url.countDocuments({ ownerUserId });
    const urls = await Url.find({ ownerUserId }).skip(skip).limit(limit).lean();
    const urlIds = urls.map(u => u._id);
    const codes = await ShortCode.find({ urlId: { $in: urlIds } }).lean();

    const codesByUrl = {};
    for (const c of codes) {
      const key = c.urlId.toString();
      if (!codesByUrl[key]) codesByUrl[key] = [];
      codesByUrl[key].push(c);
    }

    const results = urls.map(u => ({
      ...u,
      codes: codesByUrl[u._id.toString()] || []
    }));

    return success(res, 'Owner links fetched successfully', { urls: results }, 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    });
  } catch (err) {
    console.error('Error fetching owner links:', err);
    return error(res, 'Internal server error');
  }
});

module.exports = router;
