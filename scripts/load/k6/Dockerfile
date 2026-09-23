# The k6 scenarios on top of the official image. run.mjs builds this locally as
# hiveit-load-k6:local so no host directory has to be shared with Docker.
ARG K6_IMAGE=grafana/k6:latest
FROM ${K6_IMAGE}
COPY --chown=12345:12345 . /load/k6
WORKDIR /load
