import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      // Measure coverage only for component files that have unit tests.
      // Excluded from the 90% gate (same rationale as Go's main/openBrowser):
      //   - main.tsx       : entry point, not unit-testable
      //   - App.tsx        : integration-level component, tested via e2e
      //   - api.ts / terminalApi.ts: HTTP/WS clients, mocked in all component tests
      //   - MarkdownRenderer / CodeViewer: mocked in ContentPanel tests
      //   - TerminalView: mounts real @xterm/xterm/WebSocket, not meaningfully assertable in
      //     jsdom; exercised indirectly (mocked) by TerminalPanel.test.tsx and for real by the
      //     server-side integration test (tests/integration/terminal.test.ts)
      include: [
        'src/App.tsx',
        'src/components/FileTree/**/*.tsx',
        'src/components/Breadcrumb/**/*.tsx',
        'src/components/ContentTabs/**/*.tsx',
        'src/components/ContentPanel/ContentPanel.tsx',
        'src/components/ContentPanel/preview-registry.tsx',
        'src/components/ContentPanel/PdfViewer.tsx',
        'src/components/ContentPanel/SvgViewer.tsx',
        'src/components/ContentPanel/CsvViewer.tsx',
        'src/components/ContentPanel/ExcelViewer.tsx',
        'src/components/ContentPanel/PptxViewer.tsx',
        'src/components/ContentPanel/DocxViewer.tsx',
        'src/components/ContentPanel/HtmlViewer.tsx',
        'src/components/ContentPanel/FindBar.tsx',
        'src/components/ContentPanel/dom-find.ts',
        'src/components/ContentPanel/pptx/*.{ts,tsx}',
        'src/components/ContentPanel/docx/*.{ts,tsx}',
        'src/components/ContentPanel/ooxml/*.{ts,tsx}',
        'src/components/ContentPanel/xlsx/*.{ts,tsx}',
        'src/components/ContentPanel/preview-shared/*.{ts,tsx}',
        'src/components/RepoContext/**/*.tsx',
        'src/components/Search/**/*.tsx',
        'src/components/ui/button.tsx',
        'src/components/ui/dialog.tsx',
        'src/components/ui/meta-tag.tsx',
        'src/components/TerminalPanel/TerminalPanel.tsx',
        'src/components/TerminalPanel/TerminalTabStrip.tsx',
        'src/components/TerminalPanel/NewTerminalButton.tsx',
        'src/components/TerminalPanel/DockPositionControl.tsx',
        'src/components/TerminalPanel/terminal-shortcuts.ts',
        'src/components/TerminalPanel/terminal-connection.ts',
        'src/hooks/useTerminalPanel.ts',
        'src/hooks/useTerminalPanelPreference.ts',
        'src/hooks/useGitIdentityDialog.ts',
        'src/hooks/useFolderDeleteDialog.ts',
        'src/components/GoToPath/**/*.tsx',
        'src/components/ContentPanel/JSONViewer.tsx',
        'src/lib/file-tabs.ts',
        'src/lib/go-to-path.ts',
        'src/lib/sidebar-root.ts',
        'src/lib/sync.ts',
        'src/components/ReadAloud/*.{ts,tsx}',
        'src/services/readAloudApi.ts',
      ],
      exclude: ['**/*.test.tsx', '**/*.test.ts', 'src/components/ContentPanel/pptx/test-support.ts', 'src/components/ContentPanel/docx/test-support.ts', 'src/components/ContentPanel/ooxml/test-support.ts', 'src/components/ContentPanel/xlsx/test-support.ts'],
      thresholds: {
        perFile: true,
        lines: 90,
        functions: 90,
        branches: 90,
        statements: 90,
      },
    },
  },
})
