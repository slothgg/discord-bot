# Sloth.gg Discord Bot

`전)그래서 님 레이팅(aka. 그님레) | 현)sloth.gg` 디스코드 봇입니다. 슬래시 커맨드로 `server/api`를 불러 World of Tanks 전적을 보여줍니다.

## 커맨드

| 커맨드 (한국어 클라이언트) | 영문 이름 | 내용 | 부르는 API |
| --- | --- | --- | --- |
| `/레이팅 닉네임` | `/rating` | 전체 WN8·판 수·승률과 직전 조회 대비 변화량 | `GET /users/:name`, `GET /clans/:id`, `GET /stats` |
| `/라천배 닉네임` | `/recent1000` | 최근 1000판 전적 | `GET /users/:name`, `GET /clans/:id`, `GET /stats/recent` |
| `/24시간 닉네임` | `/recent24h` | 최근 24시간 전적 | 위와 같음 |
| `/알림 등록 닉네임` | `/alert add` | 이 채널에 WN8 변화 알림 등록 | `GET /users/:name`, `POST /alerts/subscriptions` |
| `/알림 해제 닉네임` | `/alert remove` | 이 채널에서 알림 해제 | `GET`·`DELETE /alerts/subscriptions` |
| `/알림 목록` | `/alert list` | 이 채널에 등록된 유저 | `GET /alerts/subscriptions` |

닉네임은 영문, 숫자, 밑줄 3~24자만 받습니다. 클랜이 없거나 클랜 조회가 실패해도 전적은 보여줍니다.

`/알림`은 서버 채널에서만 보이고, 기본으로 채널 관리 권한이 있는 멤버만 쓸 수 있습니다(서버 설정의 연동 메뉴에서 바꿀 수 있음). 등록하면 그 유저의 WN8이 직전 계산값보다 3% 이상 바뀔 때 그 채널로 알립니다. WN8은 worker가 매일 계산합니다. 클랜이 없는 유저도 crawler가 등록된 계정을 함께 수집하므로 알림이 옵니다. 다만 처음 계산된 날은 직전 값이 없어, 등록한 다음 날부터 바뀐 만큼 알립니다. 닉네임은 전체가 똑같아야 등록되고(대소문자 무시), 채널마다 50명까지입니다. 응답은 명령을 쓴 사람에게만 보입니다.

## WN8 변화 알림

`KAFKA_BROKERS`와 `BOT_API_KEY`가 있으면, 로그인한 뒤 Kafka `wn8.rating.changed`를 컨슈머 그룹 `slothgg-discord-bot`으로 구독합니다.

1. 직전 WN8보다 3% 이상 바뀐 메시지만 처리합니다. 직전 값이 없거나 0이면 건너뜁니다
2. server에서 그 계정을 등록한 채널과, 이 알림(계정, `runDate`)을 이미 보낸 채널을 가져옵니다
3. 아직 안 보낸 채널마다 보내고, 보낸 직후 server에 기록합니다. 같은 메시지를 다시 받거나 중간에 멈춰도 같은 채널에 두 번 보내지 않습니다
4. 메시지를 다 처리한 뒤에 오프셋을 커밋합니다

채널이 없어졌으면(Unknown Channel) 그 등록을 지우고, 봇에게 권한이 없으면 그 채널만 건너뜁니다. server나 Discord가 잠시 실패하면 1초부터 최대 60초 간격으로 계속 다시 시도합니다. 처음 뜰 때 커밋된 오프셋이 없으면 토픽에 남은 메시지(7일)부터 읽습니다. 구독이 복구할 수 없게 멈추면 프로세스를 끝내므로 재시작 정책(`restart: unless-stopped` 등)을 두어야 합니다.

## 환경 변수

`.env.example`을 `.env`로 복사해 채웁니다.

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `TOKEN` | 예 | Discord 봇 토큰 |
| `CLIENT_ID` | 예 | Discord 애플리케이션 ID |
| `GUILD_ID` | 아니오 | 커맨드를 이 서버에만 등록합니다(즉시 반영). 비우면 전역 등록 |
| `API_ROUTE` | 예 | `server/api` 주소 (예: `http://api:8000`) |
| `BOT_API_KEY` | `/알림`에 필요 | server의 `BOT_API_KEY`와 같은 값. 비어 있으면 `/알림`은 실패 메시지를 보냅니다 |
| `KAFKA_BROKERS` | 알림에 필요 | `wn8.rating.changed`를 읽을 브로커. infra/pipeline의 `slothgg` 네트워크에서는 `kafka:9092`. 비우면 알림을 보내지 않습니다 |

## 실행

Node 24가 필요합니다(`.nvmrc`, volta 설정 포함).

```bash
npm ci
npm run deploy-commands:dev   # 커맨드 정의가 바뀌었을 때만
npm run start:dev             # src/*.ts를 Node 24로 바로 실행(.env 읽음)
```

빌드해서 실행:

```bash
npm run build
npm run deploy-commands       # 커맨드 정의가 바뀌었을 때만
npm start
```

운영(Docker Compose): Kafka·server와 같은 `slothgg` 네트워크에 붙습니다. infra/pipeline과 server를 먼저 띄웁니다. `API_ROUTE`는 `http://genimre-api:8000`, `KAFKA_BROKERS`는 `kafka:9092`가 기본이고, 셸 환경 변수로만 바꿀 수 있습니다(`.env`의 값보다 compose 값이 먼저입니다).

```bash
docker compose up -d --build
docker compose run --rm discord-bot npm run deploy-commands   # 커맨드 정의가 바뀌었을 때만
```

Docker만 쓸 때:

```bash
docker build -t slothgg-discord-bot .
docker run --rm --env-file .env slothgg-discord-bot npm run deploy-commands   # 커맨드 등록
docker run -d --env-file .env slothgg-discord-bot
```

## 개발

```bash
npm run typecheck
npm test        # node:test로 src/**/*.test.ts 실행
npm run format
```
