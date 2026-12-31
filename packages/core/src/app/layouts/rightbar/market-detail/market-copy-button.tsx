import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { useCopyFlash } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';

export function CopyAgentButton({ t, prompt }: { readonly t: Translate; readonly prompt: string }) {
  const { copied, copy } = useCopyFlash();
  return (
    <Button type="button" size="sm" variant="outline" onClick={() => copy('agent', prompt)}>
      {copied === 'agent' ? t('askAgent.copied') : t('askAgent.copy')}
    </Button>
  );
}
