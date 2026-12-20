# Sloth.gg Discord Bot

`전)그래서 님 레이팅(aka. 그님레) | 현)sloth.gg` 디스코드 봇입니다. 슬래시 커맨드로 `server/api`를 불러 World of Tanks 전적을 보여줍니다.

## 커맨드

| 커맨드 (한국어 클라이언트) | 영문 이름 | 내용 | 부르는 API |
| --- | --- | --- | --- |
| `/레이팅 닉네임` | `/rating` | 전체 WN8·판 수·승률과 직전 조회 대비 변화량 | `GET /users/:name`, `GET /clans/:id`, `GET /stats` |
| `/라천배 닉네임` | `/recent1000` | 최근 1000판 전적 | `GET /users/:name`, `GET /clans/:id`, `GET /stats/recent` |
| `/24시간 닉네임` | `/recent24h` | 최근 24시간 전적 | 위와 같음 |

닉네임은 영문, 숫자, 밑줄 3~24자만 받습니다. 클랜이 없거나 클랜 조회가 실패해도 전적은 보여줍니다.

## 환경 변수

`.env.example`을 `.env`로 복사해 채웁니다.

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `TOKEN` | 예 | Discord 봇 토큰 |
| `CLIENT_ID` | 예 | Discord 애플리케이션 ID |
| `GUILD_ID` | 아니오 | 커맨드를 이 서버에만 등록합니다(즉시 반영). 비우면 전역 등록 |
| `API_ROUTE` | 예 | `server/api` 주소 (예: `http://api:8000`) |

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

Docker:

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
