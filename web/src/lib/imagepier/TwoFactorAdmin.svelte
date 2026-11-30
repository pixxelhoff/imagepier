<script lang="ts">
  import type { Role } from '#lib/imagepier/access.ts';
  import { ipt } from '#lib/imagepier/i18n.ts';
  import { getTwoFactorAdmin, updateTwoFactorRoles } from '#lib/imagepier/two-factor.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { Button, Checkbox, HelperText, Label, Stack, Text, toastManager } from '@immich/ui';
  import { onMount } from 'svelte';

  /** Roles that must use two-factor sign-in. */
  const ROLES: Role[] = ['admin', 'staff', 'external'];

  let requiredRoles = $state<Role[]>([]);
  let loaded = $state(false);
  let failed = $state(false);
  let saving = $state(false);

  onMount(() => {
    void getTwoFactorAdmin()
      .then((value) => {
        requiredRoles = value.requiredRoles;
        loaded = true;
      })
      .catch(() => (failed = true));
  });

  const toggle = (role: Role, checked: boolean) => {
    requiredRoles = ROLES.filter((item) => (item === role ? checked : requiredRoles.includes(item)));
  };

  const save = async () => {
    saving = true;
    try {
      ({ requiredRoles } = await updateTwoFactorRoles(requiredRoles));
      toastManager.primary($ipt('two_factor_roles_saved'));
    } catch (error) {
      handleError(error, $ipt('two_factor_save_failed'));
    } finally {
      saving = false;
    }
  };
</script>

{#if failed}
  <HelperText color="danger">{$ipt('two_factor_load_failed')}</HelperText>
{:else if loaded}
  <Stack gap={4}>
    <Label label={$ipt('two_factor_roles')} />
    <Text size="small" color="muted">{$ipt('two_factor_roles_hint')}</Text>
    <div class="flex flex-wrap gap-6">
      {#each ROLES as role (role)}
        <div class="flex items-center gap-2">
          <Checkbox
            id="imagepier-two-factor-{role}"
            size="tiny"
            checked={requiredRoles.includes(role)}
            onCheckedChange={(checked) => toggle(role, checked)}
          />
          <label for="imagepier-two-factor-{role}" class="text-sm">{$ipt(`role.${role}`)}</label>
        </div>
      {/each}
    </div>
    <Text size="small" color="muted">{$ipt('two_factor_app_hint')}</Text>
    <div>
      <Button onclick={save} loading={saving}>{$ipt('save')}</Button>
    </div>
  </Stack>
{/if}
