<script lang="ts">
  import { ASSIGNABLE_ROLES, type AssignableRole } from '#lib/imagepier/access.ts';
  import { ipt } from '#lib/imagepier/i18n.ts';
  import {
    CHECK_MODES,
    DEFAULT_IMPORT_RULES,
    FORMAT_GROUPS,
    IMPORT_CHECKS,
    getImportRules,
    updateImportRules,
    type CheckMode,
    type FormatGroup,
    type ImportCheck,
    type ImportRules,
  } from '#lib/imagepier/import.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { Button, Checkbox, Field, Label, NumberInput, Select, Stack, Switch, Text, toastManager } from '@immich/ui';
  import { onMount } from 'svelte';

  type LimitKey = 'minLongEdge' | 'maxAgeYears' | 'minFileSizeMb' | 'maxAspectRatio';

  /** Number field of a check: limits and step. */
  type Limit = { key: LimitKey; min: number; max: number; step: number };

  const LIMITS: Partial<Record<ImportCheck, Limit>> = {
    small: { key: 'minLongEdge', min: 1, max: 100_000, step: 100 },
    old: { key: 'maxAgeYears', min: 1, max: 200, step: 1 },
    file_size: { key: 'minFileSizeMb', min: 0.1, max: 1000, step: 0.1 },
    aspect: { key: 'maxAspectRatio', min: 1, max: 100, step: 0.1 },
  };

  let modes = $state<Record<string, string>>({ ...DEFAULT_IMPORT_RULES.checks });
  let values = $state<Record<LimitKey | 'minKeywords', number | undefined>>({
    minLongEdge: DEFAULT_IMPORT_RULES.minLongEdge,
    maxAgeYears: DEFAULT_IMPORT_RULES.maxAgeYears,
    minFileSizeMb: DEFAULT_IMPORT_RULES.minFileSizeMb,
    maxAspectRatio: DEFAULT_IMPORT_RULES.maxAspectRatio,
    minKeywords: DEFAULT_IMPORT_RULES.minKeywords,
  });
  let importRoles = $state<AssignableRole[]>([...DEFAULT_IMPORT_RULES.importRoles]);
  let formats = $state<FormatGroup[]>([...DEFAULT_IMPORT_RULES.formats]);
  let requirePhotographer = $state(DEFAULT_IMPORT_RULES.requirePhotographer);
  let loaded = $state(false);
  let saving = $state(false);

  const modeOptions = $derived(CHECK_MODES.map((mode) => ({ label: $ipt(`import_mode.${mode}`), value: mode })));

  const apply = (rules: ImportRules) => {
    modes = { ...rules.checks };
    values = {
      minLongEdge: rules.minLongEdge,
      maxAgeYears: rules.maxAgeYears,
      minFileSizeMb: rules.minFileSizeMb,
      maxAspectRatio: rules.maxAspectRatio,
      minKeywords: rules.minKeywords,
    };
    importRoles = [...rules.importRoles];
    formats = [...rules.formats];
    requirePhotographer = rules.requirePhotographer;
  };

  onMount(() => {
    void getImportRules()
      .then((value) => {
        apply(value);
        loaded = true;
      })
      .catch(() => (loaded = false));
  });

  /** Value within the limits; empty fields get the default. */
  const toLimit = (value: number | undefined, fallback: number, min: number, max: number) =>
    value === undefined || Number.isNaN(value) ? fallback : Math.min(Math.max(value, min), max);

  const getLimit = (limit: Limit) => {
    const value = toLimit(values[limit.key], DEFAULT_IMPORT_RULES[limit.key], limit.min, limit.max);
    return limit.step >= 1 ? Math.trunc(value) : value;
  };

  const getMode = (check: ImportCheck): CheckMode => {
    const mode = modes[check];
    return (CHECK_MODES as readonly string[]).includes(mode) ? (mode as CheckMode) : DEFAULT_IMPORT_RULES.checks[check];
  };

  const toggleFormat = (group: FormatGroup, checked: boolean) => {
    formats = checked
      ? FORMAT_GROUPS.filter((item) => item === group || formats.includes(item))
      : formats.filter((item) => item !== group);
  };

  const toggleRole = (role: AssignableRole, checked: boolean) => {
    importRoles = ASSIGNABLE_ROLES.filter((item) => (item === role ? checked : importRoles.includes(item)));
  };

  const save = async () => {
    saving = true;
    try {
      const rules: ImportRules = {
        importRoles,
        checks: Object.fromEntries(IMPORT_CHECKS.map((check) => [check, getMode(check)])) as ImportRules['checks'],
        minLongEdge: getLimit({ key: 'minLongEdge', min: 1, max: 100_000, step: 1 }),
        maxAgeYears: getLimit({ key: 'maxAgeYears', min: 1, max: 200, step: 1 }),
        minFileSizeMb: getLimit({ key: 'minFileSizeMb', min: 0.1, max: 1000, step: 0.1 }),
        maxAspectRatio: getLimit({ key: 'maxAspectRatio', min: 1, max: 100, step: 0.1 }),
        formats,
        requirePhotographer,
        minKeywords: Math.trunc(toLimit(values.minKeywords, 0, 0, 20)),
      };
      apply(await updateImportRules(rules));
      toastManager.primary($ipt('import_rules_saved'));
    } catch (error) {
      handleError(error, $ipt('import_rules_failed'));
    } finally {
      saving = false;
    }
  };
</script>

{#if loaded}
  <Stack gap={6}>
    <Stack gap={3}>
      <Label label={$ipt('import_roles')} />
      <Text size="small" color="muted">{$ipt('import_roles_hint')}</Text>
      <div class="flex flex-wrap gap-6">
        {#each ASSIGNABLE_ROLES as role (role)}
          <div class="flex items-center gap-2">
            <Checkbox
              id="imagepier-import-role-{role}"
              size="tiny"
              checked={importRoles.includes(role)}
              onCheckedChange={(checked) => toggleRole(role, checked)}
            />
            <label for="imagepier-import-role-{role}" class="text-sm">{$ipt(`role.${role}`)}</label>
          </div>
        {/each}
      </div>
    </Stack>

    <Text color="muted">{$ipt('import_rules_description')}</Text>

    <div class="flex flex-col gap-3">
      {#each IMPORT_CHECKS as check (check)}
        {const limit = LIMITS[check]}
        <div class="grid items-end gap-3 sm:grid-cols-[1fr_10rem_12rem]">
          <Text size="small">{$ipt(`import_check.${check}`)}</Text>
          <Field label={$ipt('import_rules_mode')}>
            <Select options={modeOptions} bind:value={modes[check]} />
          </Field>
          {#if limit}
            <Field label={$ipt(`import_limit.${limit.key}`)}>
              <NumberInput min={limit.min} max={limit.max} step={limit.step} bind:value={values[limit.key]} />
            </Field>
          {/if}
        </div>
        {#if check === 'format' && modes.format !== 'off'}
          <div class="flex flex-wrap gap-4 ps-2">
            {#each FORMAT_GROUPS as group (group)}
              <div class="flex items-center gap-2">
                <Checkbox
                  id="imagepier-format-{group}"
                  size="tiny"
                  checked={formats.includes(group)}
                  onCheckedChange={(checked) => toggleFormat(group, checked)}
                />
                <label for="imagepier-format-{group}" class="text-sm">{$ipt(`import_format.${group}`)}</label>
              </div>
            {/each}
          </div>
        {/if}
      {/each}
    </div>

    <Stack gap={3}>
      <Label label={$ipt('import_rules_required')} />
      <Field label={$ipt('import_rules_require_photographer')}>
        <Switch bind:checked={requirePhotographer} />
      </Field>
      <Field label={$ipt('import_rules_min_keywords')}>
        <NumberInput min={0} max={20} step={1} bind:value={values.minKeywords} />
      </Field>
    </Stack>

    <div>
      <Button onclick={save} loading={saving}>{$ipt('save')}</Button>
    </div>
  </Stack>
{/if}
