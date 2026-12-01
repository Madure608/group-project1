const express = require('express')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const User = require('../models/User')

const router = express.Router()

const createToken = user => jwt.sign(
  { userId: user._id.toString(), role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
)

router.post('/register', async (req, res) => {
  const { name, email, password, role } = req.body

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    password.length < 8
  ) {
    return res.status(400).json({ message: 'Valid name, email, and password are required' })
  }

  if (role === 'admin') {
    return res.status(403).json({ message: 'Admin accounts cannot be registered publicly' })
  }

  if (role !== undefined && role !== 'employee') {
    return res.status(400).json({ message: 'Role must be employee' })
  }

  try {
    const normalizedEmail = email.trim().toLowerCase()
    const existingUser = await User.findOne({ email: normalizedEmail })

    if (existingUser) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    const hashedPassword = await bcrypt.hash(password, 12)
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: role || 'employee'
    })

    return res.status(201).json({
      token: createToken(user),
      role: user.role,
      userId: user._id.toString(),
      name: user.name
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    console.error('Registration failed:', error)
    return res.status(500).json({ message: 'Unable to register account' })
  }
})

router.post('/login', async (req, res) => {
  const { email, password } = req.body

  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ message: 'Email and password are required' })
  }

  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password')

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ message: 'Invalid email or password' })
    }

    return res.json({
      token: createToken(user),
      role: user.role,
      userId: user._id.toString(),
      name: user.name
    })
  } catch (error) {
    console.error('Login failed:', error)
    return res.status(500).json({ message: 'Unable to log in' })
  }
})

module.exports = router
