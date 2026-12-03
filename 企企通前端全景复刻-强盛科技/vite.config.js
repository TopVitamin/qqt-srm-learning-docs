import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5174,
  },
  preview: {
    host: '127.0.0.1',
    port: 4174,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) return 'vendor';
          if (id.includes('/src/data/') || id.includes('/src/store/')) return 'srm-core';
          if (id.includes('/src/components/')) return 'qqt-ui';
          if (id.includes('/src/pages/BaseAndSupplierPages')) return 'pages-base-supplier';
          if (id.includes('/src/pages/DemandAndSourcingPages')) return 'pages-demand-sourcing';
          if (id.includes('/src/pages/ContractAndOrderPages')) return 'pages-contract-order';
          if (id.includes('/src/pages/LogisticsAndQualityPages')) return 'pages-logistics-quality';
          if (id.includes('/src/pages/FinanceAndPerfPages')) return 'pages-finance-perf';
          if (id.includes('/src/pages/PlatformAndReportPages') || id.includes('/src/pages/WorkbenchPages')) return 'pages-platform-workbench';
        },
      },
    },
  },
});
