import { AuthPage } from '@/components/auth-page';
import { ForgotForm } from '@/components/auth-forms';
import { getT } from '@/i18n/server';

export default async function Page() {
  const L = await getT();
  return (
    <AuthPage title={L.forgot.title} back>
      <ForgotForm />
    </AuthPage>
  );
}
