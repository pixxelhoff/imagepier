<script lang="ts">
  import { PRIVATE_TARGET, type Area } from '#lib/imagepier/access.ts';
  import { ipt } from '#lib/imagepier/i18n.ts';
  import { Field, FormModal, Select, Stack, Text } from '@immich/ui';
  import { mdiFolderMultipleImage } from '@mdi/js';

  type Props = {
    title: string;
    hint?: string;
    areas: Area[];
    /** Offers the own photos of the user as target (media managers). */
    canPrivate?: boolean;
    onClose: (areaId?: string) => void;
  };

  let { title, hint, areas, canPrivate = false, onClose }: Props = $props();

  let areaId = $state('');

  const options = $derived([
    ...areas.map((area) => ({ label: area.name, value: area.id })),
    ...(canPrivate ? [{ label: $ipt('move_to_private'), value: PRIVATE_TARGET }] : []),
  ]);

  $effect(() => {
    if (!areaId && options.length > 0) {
      areaId = options[0].value;
    }
  });

  const onSubmit = () => onClose(areaId || undefined);
</script>

<FormModal {title} icon={mdiFolderMultipleImage} onClose={() => onClose()} {onSubmit} size="small">
  <Stack gap={4}>
    {#if hint}
      <Text size="small" color="muted">{hint}</Text>
    {/if}

    <Field label={$ipt('area')}>
      <Select bind:value={areaId} {options} />
    </Field>

    {#if areaId === PRIVATE_TARGET}
      <Text size="small" color="muted">{$ipt('move_to_private_hint')}</Text>
    {/if}
  </Stack>
</FormModal>
