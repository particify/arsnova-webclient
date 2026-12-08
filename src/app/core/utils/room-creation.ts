import {
  AuthenticationProvider,
  AuthenticationProviderRole,
  AuthenticationProviderType,
} from '@app/core/models/api-config';
import { AuthenticatedUser } from '@app/core/models/authenticated-user';

/**
 * Whether the user may create a room: with a verified account, or as a guest
 * where guest accounts may create rooms.
 */
export function canCreateRoom(
  providers: AuthenticationProvider[],
  auth?: AuthenticatedUser
): boolean {
  const anonymousProvider = providers.find(
    (p) => p.type === AuthenticationProviderType.ANONYMOUS
  );
  return (
    !!anonymousProvider?.allowedRoles.includes(
      AuthenticationProviderRole.MODERATOR
    ) || !!auth?.verified
  );
}
