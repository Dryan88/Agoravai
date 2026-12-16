# Painel de Aprovação & Fluxo Criativo — Comunicação Interna e Marketing

Plataforma full-stack para solicitação, produção, aprovação sequencial, acompanhamento de protocolos e entrega automatizada por e-mail corporativo (Gmail) para equipes de Comunicação Interna, Design e Agência Parceira.

## Arquitetura

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Motion (`motion/react`), Lucide Icons.
- **Backend**: Express (`server.ts`) com API REST autenticada, sincronização em tempo real via Server-Sent Events (`/api/events`) e persistência em arquivo JSON (`data/zaaz-db.json` ou variável `ZAAZ_DB_PATH`).
- **Cloud Backup & Sync (Opcional)**: Firebase Authentication (Google Sign-In) + Cloud Firestore (`workspaces/{workspaceId}`, `publicConfig`, `assets`, `pieces`, `pieceAssets`) com regras granulares em `firestore.rules`.
- **Disparo de E-mails**: OAuth 2.0 client-side (Google Identity Services + Firebase Auth) enviando MIME/HTML + anexo via `POST /api/gmail/send` na Gmail API.

## Funcionalidades Principais

1. **Solicitação Pública para Clientes Internos (`?form=solicitar`)**:
   - Formulário institucional com comunicado configurável pelo ADM, SLA automático em dias úteis por tipo de peça, validação de domínio corporativo de e-mail e cartão de confirmação com número de protocolo (ocultando dados internos de triagem/equipe).
2. **Aprovação em Sequência & Fila de Design**:
   - Atribuição automática de designers balanceada por fila ativa e produtividade nos últimos 30 dias, com opção de reatribuição manual pelo ADM.
   - Fluxo visual passo a passo estilo acompanhamento ao vivo (`Pedido → Design → Aprovação → Agência → Entrega`), versionamento v1/v2+ e histórico auditável.
3. **Painéis Segmentados por Perfil (RBAC)**:
   - **ADM**: Gestão completa de marca, usuários, senhas, códigos de recuperação, SLAs, banners, aparência/fontes, edição de detalhes e exclusão de protocolos.
   - **Comunicação (`aprovador`)**: Painel completo, aprovações sequenciais, pedidos de ajuste, relatórios e disparos de Gmail.
   - **Design (`design`)**: Acesso restrito à fila sincronizada de produção e envio de versões.
   - **Agência (`agencia`)**: Portal externo isolado com trava opcional pelo ADM.
4. **Personalização de Aparência & Fontes**:
   - 7 presets prontos (Claros e Modo Escuro), 6 combinações tipográficas (`Outfit`, `Plus Jakarta Sans`, `Bricolage Grotesque`, `Manrope`, `DM Sans`, `Fraunces`, `Playfair Display`, etc.), 9 seletores de cor para fundo, barra lateral, cabeçalho, cartões e tipografia + verificador automático de contraste WCAG.

## Scripts & Verificação

```bash
# Instalar dependências
npm install

# Executar servidor em desenvolvimento (porta 3000)
npm run dev

# Executar suíte automatizada de testes (unitários + integração HTTP)
npm test

# Verificação de tipos TypeScript e build de produção
npm run lint
npm run build

# Auditoria das regras de segurança Firestore
npx eslint --format stylish firestore.rules
```

## Variáveis de Ambiente

Consulte `.env.example` para referência. Nenhuma chave secreta deve ser versionada no código-fonte. Em produção, recomenda-se definir `AUTH_SESSION_SECRET` (mínimo 16 caracteres) para manter tokens de sessão válidos entre reinicializações do servidor.
