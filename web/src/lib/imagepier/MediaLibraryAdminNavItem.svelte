<script lang="ts">
  import { ipt } from '#lib/imagepier/i18n.ts';
  import { NavbarItem } from '@immich/ui';
  import {
    mdiBullhornOutline,
    mdiFolderMultipleImage,
    mdiTagMultipleOutline,
    mdiTextBoxSearchOutline,
    mdiTrashCanOutline,
    mdiTrayArrowUp,
    mdiTwoFactorAuthentication,
  } from '@mdi/js';
</script>

<NavbarItem title={$ipt('areas')} href="/admin/media-library" icon={mdiFolderMultipleImage} />
<NavbarItem title={$ipt('keywords')} href="/admin/keywords" icon={mdiTagMultipleOutline} />
<NavbarItem title={$ipt('channels')} href="/admin/channels" icon={mdiBullhornOutline} />
<NavbarItem title={$ipt('import_rules')} href="/admin/import" icon={mdiTrayArrowUp} />
<NavbarItem title={$ipt('admin_trash')} href="/admin/trash" icon={mdiTrashCanOutline} />
<NavbarItem title={$ipt('audit_title')} href="/admin/audit" icon={mdiTextBoxSearchOutline} />
<NavbarItem title={$ipt('security_title')} href="/admin/security" icon={mdiTwoFactorAuthentication} />
