import { useLocalSearchParams } from 'expo-router';

import { VerifyCodeScreen } from '@/screens/auth/verify-code-screen';

export default function VerifyEmailRoute() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  return <VerifyCodeScreen email={email ?? ''} purpose="signup" />;
}
