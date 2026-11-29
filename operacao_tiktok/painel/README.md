# Painel Central HeadMKT (TikTok)

Painel operacional local com:

- fila editorial carregada do calendário CSV
- pipeline de produção por estágios
- botões/links das ferramentas externas no estágio certo
- integração TikTok via OAuth + Content Posting API (Direct Post)
- modo DEMO sem credenciais

## Subir o painel

```bash
cd operacao_tiktok/painel
npm install
npm start
```

Abra: http://localhost:8787

## Conectar a conta (OAuth)

1. Crie um app em https://developers.tiktok.com/
2. Ative **Content Posting API**
3. Peça o escopo `video.publish` (e `user.info.basic`)
4. Copie `.env.example` para `.env` e preencha:
   - `TIKTOK_CLIENT_KEY`
   - `TIKTOK_CLIENT_SECRET`
   - `TIKTOK_REDIRECT_URI=http://localhost:8787/api/tiktok/callback`
5. Defina `TIKTOK_DEMO_MODE=false`
6. No painel, clique **Conectar TikTok (OAuth)**

Sem auditoria do app TikTok, posts via Direct Post tendem a ficar privados (`SELF_ONLY`).

## Fluxo de uso

1. Pesquisa / afiliação → abre TikTok Shop Affiliate + Creative Center
2. Roteiro / QA → feito no painel
3. Criativo / edição → CapCut, Pippit, CreatOK, Symphony, OpusClip etc.
4. Publicação → API do painel (ou Predis como fallback externo)
5. Métricas → registro local para realimentar o próximo lote

## Endpoints úteis

- `GET /api/dashboard`
- `GET /api/tiktok/connect`
- `POST /api/tiktok/publish`
- `PATCH /api/contents/:id`

## Deploy automático na VPS

Já existe workflow pronto em `.github/workflows/deploy-vps.yml` para deploy a cada push na `master`.
Configure os secrets descritos em `DEPLOY_VPS.md`.
