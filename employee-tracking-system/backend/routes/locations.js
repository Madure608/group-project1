const express = require('express')
const mongoose = require('mongoose')
const Location = require('../models/Location')
const authenticate = require('../middleware/authenticate')

const router = express.Router()

router.get('/:userId', authenticate, async (req, res) => {
  const { userId } = req.params
  const { date } = req.query

  if (!/^[a-f\d]{24}$/i.test(userId) || !mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'A valid userId is required' })
  }

  if (
    req.user.role !== 'admin' &&
    req.user.userId.toLowerCase() !== userId.toLowerCase()
  ) {
    return res.status(403).json({ message: 'You cannot access locations for this user' })
  }

  const start = typeof date === 'string' ? new Date(`${date}T00:00:00.000Z`) : null

  if (
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !start ||
    Number.isNaN(start.getTime()) ||
    start.toISOString().slice(0, 10) !== date
  ) {
    return res.status(400).json({ message: 'date must be a valid YYYY-MM-DD value' })
  }

  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 1)

  try {
    const locations = await Location.find({
      userId,
      timestamp: { $gte: start, $lt: end }
    }).sort({ timestamp: 1 })

    return res.json(locations)
  } catch (error) {
    console.error('Location lookup failed:', error)
    return res.status(500).json({ message: 'Unable to retrieve locations' })
  }
})

module.exports = router
