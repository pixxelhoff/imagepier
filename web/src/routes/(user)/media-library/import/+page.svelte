<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import ImportPage from '#lib/imagepier/ImportPage.svelte';
  import ImportRulesAdmin from '#lib/imagepier/ImportRulesAdmin.svelte';
  import { ipt } from '#lib/imagepier/i18n.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { Heading, Stack } from '@immich/ui';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();
</script>

<UserPageLayout title={data.meta.title}>
  <div class="m-auto w-full max-w-5xl py-5">
    <Stack gap={8}>
      <ImportPage />
      {#if authManager.user.isAdmin}
        <section>
          <Heading size="tiny" tag="h2" class="mb-4">{$ipt('import_rules')}</Heading>
          <ImportRulesAdmin />
        </section>
      {/if}
    </Stack>
  </div>
</UserPageLayout>
