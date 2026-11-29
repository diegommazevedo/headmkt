# Deploy automático para VPS

Este repositório já está configurado com workflow em `.github/workflows/deploy-vps.yml`.

## Secrets necessários no GitHub

No repositório `Settings > Secrets and variables > Actions`, crie:

- `VPS_HOST` (IP ou domínio)
- `VPS_USER` (usuário SSH)
- `VPS_SSH_KEY` (chave privada SSH)
- `VPS_PORT` (opcional, padrão 22)
- `VPS_APP_DIR` (ex: `/var/www/headmkt-painel`)

## Pré-requisitos na VPS

- Node.js 20+
- PM2 instalado globalmente: `npm i -g pm2`
- Pasta de destino existente com permissões do usuário SSH

## Fluxo

A cada push na `master`:
1. GitHub Actions envia `operacao_tiktok/painel` para a VPS
2. Executa `npm ci --omit=dev`
3. Cria `.env` a partir do `.env.example` se não existir
4. Sobe/reinicia processo PM2 `headmkt-painel`

## Variáveis do `.env` na VPS

Edite `${VPS_APP_DIR}/.env` com credenciais reais do TikTok OAuth/API.
