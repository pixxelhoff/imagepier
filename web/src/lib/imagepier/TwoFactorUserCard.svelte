<script lang="ts">
  import AdminCard from '#lib/components/AdminCard.svelte';
  import { ipt } from '#lib/imagepier/i18n.ts';
  import {
    getTwoFactorAdmin,
    resetTwoFactor,
    updateTwoFactorOverride,
    type TwoFactorAdmin,
  } from '#lib/imagepier/two-factor.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { Button, Field, HelperText, Select, Stack, Text, modalManager, toastManager } from '@immich/ui';
  import { mdiTwoFactorAuthentication } from '@mdi/js';

  /** Two-factor sign-in of one user: status, rule (as the role, required, exempt) and reset. */
  type Props = {
    userId: string;
  };

  const { userId }: Props = $props();

  let data = $state<TwoFactorAdmin>();
  let failed = $state(false);

  const load = async () => {
    try {
      data = await getTwoFactorAdmin();
      failed = false;
    } catch {
      failed = true;
    }
  };

  $effect(() => {
    if (userId) {
      void load();
    }
  });

  const enabled = $derived(!!data?.enabled.includes(userId));

  const options = $derived(
    (['role', 'required', 'exempt'] as const).map((value) => ({
      label: $ipt(`two_factor_override.${value}`),
      value,
    })),
  );

  const getOverride = () => data?.overrides[userId] ?? 'role';

  const setOverride = async (value: string) => {
    const override = value === 'required' || value === 'exempt' ? value : null;
    try {
      await updateTwoFactorOverride(userId, override);
      toastManager.primary($ipt('access_saved'));
      await load();
    } catch (error) {
      handleError(error, $ipt('two_factor_save_failed'));
    }
  };

  const reset = async () => {
    const isConfirmed = await modalManager.showDialog({ prompt: $ipt('two_factor_reset_hint') });
    if (!isConfirmed) {
      return;
    }
    try {
      await resetTwoFactor(userId);
      toastManager.primary($ipt('two_factor_reset_done'));
      await load();
    } catch (error) {
      handleError(error, $ipt('two_factor_save_failed'));
    }
  };
</script>

<AdminCard icon={mdiTwoFactorAuthentication} title={$ipt('two_factor_title')}>
  {#if failed}
    <HelperText color="danger">{$ipt('two_factor_load_failed')}</HelperText>
  {:else if data}
    <Stack gap={4}>
      <Text>{enabled ? $ipt('two_factor_user_enabled') : $ipt('two_factor_user_not_enabled')}</Text>
      <Field label={$ipt('two_factor_override')}>
        <Select {options} bind:value={getOverride, (value) => void setOverride(value)} />
      </Field>
      {#if enabled}
        <div>
          <Button size="small" variant="outline" onclick={reset}>{$ipt('two_factor_reset')}</Button>
        </div>
      {/if}
    </Stack>
  {/if}
</AdminCard>
