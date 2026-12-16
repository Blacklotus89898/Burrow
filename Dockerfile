FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build && mkdir /out-data

FROM gcr.io/distroless/nodejs22-debian12:nonroot
COPY --from=build /src/dist /app
COPY --from=build --chown=65532:65532 /out-data /data
ENV BURROW_DATA=/data PORT=8080
EXPOSE 8080
VOLUME ["/data"]
USER 65532:65532
CMD ["/app/main.mjs"]
