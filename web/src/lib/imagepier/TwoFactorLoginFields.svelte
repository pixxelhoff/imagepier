<script lang="ts">
  import Qrcode from '#lib/components/shared-components/Qrcode.svelte';
  import { ipt } from '#lib/imagepier/i18n.ts';
  import { formatSecret, type TwoFactorChallenge } from '#lib/imagepier/two-factor.ts';
  import { Button, Field, Input, Text } from '@immich/ui';

  /** Second step of the sign-in: code of the authenticator app, while setting up with QR code and key. */
  type Props = {
    challenge: TwoFactorChallenge;
    code: string;
    onCancel: () => void;
  };

  let { challenge, code = $bindable(), onCancel }: Props = $props();
</script>

{#if challenge.state === 'setup'}
  <Text size="small">{$ipt('two_factor_setup_login')}</Text>
  {#if challenge.uri}
    <div class="flex justify-center">
      <Qrcode value={challenge.uri} width={200} />
    </div>
  {/if}
  {#if challenge.secret}
    <div class="text-center">
      <code class="break-all">{formatSecret(challenge.secret)}</code>
    </div>
  {/if}
{:else}
  <Text size="small">{$ipt('two_factor_code_hint')}</Text>
{/if}

<Field label={$ipt('two_factor_code')} required="indicator">
  <Input id="two-factor-code" name="code" autocomplete="one-time-code" bind:value={code} />
</Field>

<div>
  <Button type="button" variant="ghost" size="small" onclick={onCancel}>{$ipt('two_factor_back')}</Button>
</div>
