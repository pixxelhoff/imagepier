<script lang="ts">
  import Qrcode from '#lib/components/shared-components/Qrcode.svelte';
  import { ipt } from '#lib/imagepier/i18n.ts';
  import {
    disableTwoFactor,
    enableTwoFactor,
    formatSecret,
    getMyTwoFactor,
    startTwoFactorSetup,
  } from '#lib/imagepier/two-factor.ts';
  import { Button, Field, HelperText, Input, Stack, Text, toastManager } from '@immich/ui';
  import { onMount } from 'svelte';

  /** Own two-factor sign-in in the account settings. */
  let status = $state<{ enabled: boolean; required: boolean }>();
  let failed = $state(false);
  let setup = $state<{ secret: string; uri: string }>();
  let code = $state('');
  let error = $state('');
  let busy = $state(false);

  const load = async () => {
    try {
      status = await getMyTwoFactor();
      failed = false;
    } catch {
      failed = true;
    }
  };

  onMount(() => {
    void load();
  });

  const run = async (task: () => Promise<void>) => {
    busy = true;
    error = '';
    try {
      await task();
    } catch {
      error = $ipt('two_factor_failed');
    } finally {
      busy = false;
    }
  };

  const start = () =>
    run(async () => {
      setup = await startTwoFactorSetup();
      code = '';
    });

  const confirm = () =>
    run(async () => {
      await enableTwoFactor(code);
      setup = undefined;
      code = '';
      toastManager.primary($ipt('two_factor_saved'));
      await load();
    });

  const turnOff = () =>
    run(async () => {
      await disableTwoFactor(code);
      code = '';
      toastManager.primary($ipt('two_factor_removed'));
      await load();
    });
</script>

<section class="my-4">
  <div class="flex flex-col gap-4 sm:ms-8">
    {#if failed}
      <HelperText color="danger">{$ipt('two_factor_load_failed')}</HelperText>
    {:else if status}
      <Stack gap={4}>
        <Text>{status.enabled ? $ipt('two_factor_enabled') : $ipt('two_factor_disabled_status')}</Text>
        {#if status.required}
          <Text size="small" color="muted">{$ipt('two_factor_required_hint')}</Text>
        {/if}
        <Text size="small" color="muted">{$ipt('two_factor_app_hint')}</Text>

        {#if !status.enabled && !setup}
          <div>
            <Button size="small" onclick={start} loading={busy}>{$ipt('two_factor_setup')}</Button>
          </div>
        {:else if setup}
          <Text size="small">{$ipt('two_factor_setup_hint')}</Text>
          <Qrcode value={setup.uri} width={200} />
          <code class="break-all">{formatSecret(setup.secret)}</code>
          <Field label={$ipt('two_factor_code')}>
            <Input autocomplete="one-time-code" bind:value={code} />
          </Field>
          <div>
            <Button size="small" onclick={confirm} loading={busy} disabled={!code}>{$ipt('two_factor_confirm')}</Button>
          </div>
        {:else if !status.required}
          <Field label={$ipt('two_factor_code')} description={$ipt('two_factor_turn_off_hint')}>
            <Input autocomplete="one-time-code" bind:value={code} />
          </Field>
          <div>
            <Button size="small" color="danger" onclick={turnOff} loading={busy} disabled={!code}>
              {$ipt('two_factor_turn_off')}
            </Button>
          </div>
        {/if}

        {#if error}
          <HelperText color="danger">{error}</HelperText>
        {/if}
      </Stack>
    {/if}
  </div>
</section>
