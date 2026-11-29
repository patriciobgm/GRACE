FROM alpine:3.23

RUN apk add --no-cache ollama

ENV OLLAMA_HOST=0.0.0.0:11434 OLLAMA_MODELS=/root/.ollama/models
EXPOSE 11434
ENTRYPOINT ["ollama"]
CMD ["serve"]
