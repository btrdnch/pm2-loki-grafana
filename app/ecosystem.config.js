module.exports = {
  apps: [
    {
      name: 'api-gateway',
      script: 'logger.js',
      env: { SERVICE_NAME: 'api-gateway', LOG_INTERVAL_MS: '700' },
      out_file: '/pm2-logs/api-gateway-out.log',
      error_file: '/pm2-logs/api-gateway-error.log',
      merge_logs: false,
    },
    {
      name: 'order-service',
      script: 'logger.js',
      env: { SERVICE_NAME: 'order-service', LOG_INTERVAL_MS: '1100' },
      out_file: '/pm2-logs/order-service-out.log',
      error_file: '/pm2-logs/order-service-error.log',
      merge_logs: false,
    },
    {
      name: 'payment-service',
      script: 'logger.js',
      env: { SERVICE_NAME: 'payment-service', LOG_INTERVAL_MS: '1800' },
      out_file: '/pm2-logs/payment-service-out.log',
      error_file: '/pm2-logs/payment-service-error.log',
      merge_logs: false,
    },
  ],
}
