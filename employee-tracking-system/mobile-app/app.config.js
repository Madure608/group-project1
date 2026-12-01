const appConfig = require('./app.json').expo

module.exports = ({ config }) => ({
  ...config,
  ...appConfig,
  extra: {
    ...config.extra,
    ...appConfig.extra,
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL || process.env.API_BASE_URL || 'https://group-project1-employee-tracking-sy.vercel.app'
  }
})
