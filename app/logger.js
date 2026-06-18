'use strict'

const pino = require('pino')

const name = process.env.SERVICE_NAME || 'service'
const baseInterval = parseInt(process.env.LOG_INTERVAL_MS || '1000', 10)

const logger = pino({ name })

const scenarios = [
  () => logger.info(
    { requestId: rid(), method: 'GET', path: '/api/orders', duration: rand(20, 150), statusCode: 200 },
    'request handled'
  ),
  () => logger.info(
    { requestId: rid(), method: 'POST', path: '/api/orders', duration: rand(80, 250), statusCode: 201, orderId: rid() },
    'order created'
  ),
  () => logger.warn(
    { requestId: rid(), method: 'GET', path: '/api/orders', duration: rand(600, 1800), statusCode: 200 },
    'slow request'
  ),
  () => logger.error(
    { requestId: rid(), method: 'POST', path: '/api/payments', duration: rand(100, 400), statusCode: 500, err: 'upstream timeout' },
    'request failed'
  ),
  () => logger.debug(
    { cacheKey: `user:${rand(1, 100)}`, hit: Math.random() > 0.4 },
    'cache lookup'
  ),
  () => logger.warn(
    { queueDepth: rand(80, 120), threshold: 80 },
    'queue depth high'
  ),
  () => logger.info(
    { userId: rand(1, 1000), action: 'login', provider: 'local' },
    'user authenticated'
  ),
  () => logger.error(
    { dbHost: 'postgres:5432', attempt: rand(1, 3), err: 'ECONNREFUSED' },
    'db connection failed'
  ),
  () => logger.info(
    { job: `export-${rid()}`, records: rand(100, 5000), elapsed: rand(200, 3000) },
    'background job completed'
  ),
  () => logger.warn(
    { userId: rand(1, 1000), attempts: rand(3, 5) },
    'rate limit reached'
  ),
]

function rid() {
  return Math.random().toString(36).slice(2, 10)
}

function rand(min, max) {
  return Math.floor(Math.random() * (max - min)) + min
}

function emit() {
  const fn = scenarios[Math.floor(Math.random() * scenarios.length)]
  fn()
  setTimeout(emit, baseInterval + rand(0, Math.floor(baseInterval * 0.5)))
}

emit()
