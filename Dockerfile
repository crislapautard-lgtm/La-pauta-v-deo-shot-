FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates espeak-ng fonts-dejavu-core librsvg2-bin && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server ./server
ENV NODE_ENV=production
ENV PORT=8787
ENV VIDEO_OUTPUT_DIR=/app/video-output
RUN mkdir -p /app/video-output
EXPOSE 8787
CMD ["npm", "run", "server"]
