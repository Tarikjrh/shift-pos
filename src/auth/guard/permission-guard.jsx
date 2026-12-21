import { m } from 'framer-motion';

import Container from '@mui/material/Container';
import Typography from '@mui/material/Typography';

import { useTranslate } from 'src/locales';
import { ForbiddenIllustration } from 'src/assets/illustrations';

import { varBounce, MotionContainer } from 'src/components/animate';

import { usePermissions } from '../hooks';

// ----------------------------------------------------------------------

/**
 * Renders children only with the permission (string) or any of the permissions (array).
 *
 *   <PermissionGuard permission="settings.manage" hasContent>…page…</PermissionGuard>
 *
 * hasContent: show a "no access" message instead of rendering nothing.
 * UI only: the database enforces the same permissions with RLS.
 */
export function PermissionGuard({ sx, children, hasContent, permission }) {
  const { t } = useTranslate('auth');
  const { can, canAny, isStaff, hookActive } = usePermissions();

  const allowed = Array.isArray(permission) ? canAny(permission) : can(permission);

  if (allowed) return <>{children}</>;

  if (!hasContent) return null;

  return (
    <Container
      component={MotionContainer}
      sx={[{ textAlign: 'center', py: 5 }, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      <m.div variants={varBounce('in')}>
        <Typography variant="h3" sx={{ mb: 2 }}>
          {isStaff ? t('No access') : t('Your account isn’t set up yet')}
        </Typography>
      </m.div>

      <m.div variants={varBounce('in')}>
        <Typography sx={{ color: 'text.secondary' }}>
          {isStaff && t('Your role doesn’t allow this. Ask a manager if you need access.')}
          {!isStaff &&
            hookActive &&
            t(
              'You’re signed in, but you’re not linked to an active staff member. Ask an admin to add you.'
            )}
          {!isStaff &&
            !hookActive &&
            t(
              'Logins can’t carry roles yet: the “Customize Access Token” hook isn’t enabled for this business’s Supabase project. Enable it, then sign in again.'
            )}
        </Typography>
      </m.div>

      <m.div variants={varBounce('in')}>
        <ForbiddenIllustration sx={{ my: { xs: 5, sm: 10 } }} />
      </m.div>
    </Container>
  );
}
