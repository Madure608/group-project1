const jwt = require('jsonwebtoken')

const authenticate = (req, res, next) => {
  const authorization = req.headers.authorization || ''
  const [scheme, token] = authorization.split(' ')

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ message: 'Authentication token is required' })
  }

  try {
    const identity = jwt.verify(token, process.env.JWT_SECRET)

    if (
      typeof identity.userId !== 'string' ||
      !['admin', 'employee'].includes(identity.role)
    ) {
      return res.status(401).json({ message: 'Invalid authentication token' })
    }

    req.user = identity
    return next()
  } catch (error) {
    return res.status(401).json({ message: 'Invalid authentication token' })
  }
}

module.exports = authenticate
