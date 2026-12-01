const appConfig = require('./app.json').expo

module.exports = ({ config }) => ({
  ...config,
  ...appConfig,
  extra: {
    ...config.extra,
    ...appConfig.extra,
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL || process.env.API_BASE_URL || 'http://192.168.1.88:5001'
  }
})
