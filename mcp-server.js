require('dotenv').config({ quiet: true });
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const {
  getAllTargets,
  getLatestCheck,
  addTarget,
  getHistoryByTargetId,
} = require('./database');

// 1) Server'ı oluştur: bu, Claude'un "kim olduğunu" tanıdığı kimlik
const server = new McpServer({
  name: 'izleme-sistemi',
  version: '1.0.0',
});

// 2) Tool: hedefleri listele
server.registerTool(
  'list_targets',
  {
    title: 'Hedefleri Listele',
    description: 'İzlenen tüm hedefleri (URL, isim, aktif mi, kontrol aralığı) listeler.',
    inputSchema: {},
  },
  async () => {
    const targets = await getAllTargets();
    return {
      content: [{ type: 'text', text: JSON.stringify(targets, null, 2) }],
    };
  }
);

// 3) Tool: anlık durum özeti (kim up, kim down)
server.registerTool(
  'get_status',
  {
    title: 'Durum Özeti',
    description: 'Tüm hedeflerin son kontrol sonucunu (up/down, yanıt süresi) getirir.',
    inputSchema: {},
  },
  async () => {
    const targets = await getAllTargets();
    const results = [];
    for (const t of targets) {
      const check = await getLatestCheck(t.url);
      results.push({
        name: t.name,
        url: t.url,
        up: check ? check.up : null,
        responseMs: check ? check.response_ms : null,
        checkedAt: check ? check.checked_at : null,
      });
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(results, null, 2) }],
    };
  }
);

// 4) Tool: yeni hedef ekle (parametre alan bir tool örneği)
server.registerTool(
  'add_target',
  {
    title: 'Yeni Hedef Ekle',
    description: 'İzleme listesine yeni bir URL ekler.',
    inputSchema: {
      url: z.string().describe('İzlenecek URL'),
      name: z.string().describe('Hedefin ismi'),
      intervalSeconds: z.number().optional().describe('Kontrol aralığı (saniye), varsayılan 10'),
    },
  },
  async ({ url, name, intervalSeconds }) => {
    await addTarget(url, name, intervalSeconds || 10);
    return {
      content: [{ type: 'text', text: `Eklendi: ${name} (${url})` }],
    };
  }
);

// 5) Tool: geçmiş kontrolleri getir
server.registerTool(
  'get_history',
  {
    title: 'Geçmiş Kontrolleri Getir',
    description: 'Bir hedefin geçmiş kontrol sonuçlarını (id ile) getirir.',
    inputSchema: {
      targetId: z.number().describe('Hedefin ID değeri (list_targets ile bulunur)'),
      limit: z.number().optional().describe('Kaç kayıt getirileceği, varsayılan 50'),
    },
  },
  async ({ targetId, limit }) => {
    const history = await getHistoryByTargetId(targetId, { limit: limit || 50 });
    return {
      content: [{ type: 'text', text: JSON.stringify(history, null, 2) }],
    };
  }
);

// 6) Server'ı stdio (terminal giriş/çıkış) üzerinden yayına aç
const transport = new StdioServerTransport();
server.connect(transport);
