import { createElement as h, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';

const COPIED_MS = 1200;

export function CopyAgentButton({ t, prompt }: { readonly t: Translate; readonly prompt: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => {
        void writeClipboard(prompt).then((ok) => {
          if (!ok) return;
          setCopied(true);
          setTimeout(() => setCopied(false), COPIED_MS);
        });
      }}
    >
      {copied ? t('askAgent.copied') : t('askAgent.copy')}
    </Button>
  );
}
