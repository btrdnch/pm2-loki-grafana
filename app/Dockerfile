FROM node:20-alpine

RUN npm install -g pm2 && \
    apk add --no-cache logrotate

WORKDIR /app

COPY package.json .
RUN npm install --omit=dev

COPY ecosystem.config.js .
COPY logger.js .
COPY logrotate.conf /etc/logrotate.d/pm2
COPY entrypoint.sh .
RUN chmod +x entrypoint.sh

CMD ["/app/entrypoint.sh"]
