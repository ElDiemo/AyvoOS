import { ModuleHeader, ModuleNav } from '@/components/shell/module-header';
import { PageHeader } from '@/components/ui';
import type { HotelsPageId } from '@/lib/navigation';

/**
 * The header of the Zákazníci pages. The hotel pages keep the shared module header (tabs above
 * the title), exactly as before. `layout="customers"` follows the owner's design (2026-12-20) for
 * the list, the facility pages and the types only: the title with its actions first, the tabs
 * under it, or no tabs on a form or detail (`tabs={false}`, with its way back). It changes no
 * other module and not the shared frame.
 */
export function HotelsHeader(props: {
  active: HotelsPageId;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
  layout?: 'customers';
  tabs?: boolean;
}) {
  const { layout, tabs = true, ...rest } = props;
  if (layout !== 'customers') return <ModuleHeader module="hotels" {...rest} />;
  return (
    <>
      <PageHeader
        title={rest.title}
        subtitle={rest.subtitle}
        actions={rest.actions}
        back={rest.back}
      />
      {tabs && <ModuleNav module="hotels" active={rest.active} />}
    </>
  );
}
