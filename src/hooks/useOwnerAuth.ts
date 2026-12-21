import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { googleSignIn, initAuth, logoutOwner } from '../services/firebase';
import { cameraManager } from '../services/cameraManager';

export function useOwnerAuth(onSignedOut?: () => void) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [ownerUser, setOwnerUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isOwnerLoggingIn, setIsOwnerLoggingIn] = useState(false);
  const [ownerAuthError, setOwnerAuthError] = useState<string | null>(null);

  const onSignedOutRef = useRef(onSignedOut);
  useEffect(() => {
    onSignedOutRef.current = onSignedOut;
  }, [onSignedOut]);

  useEffect(() => {
    const unsub = initAuth(
      (user, token) => {
        setOwnerUser(user);
        setDriveToken(token);
        setIsCheckingAuth(false);
      },
      () => {
        setOwnerUser(null);
        setDriveToken(null);
        onSignedOutRef.current?.();
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  const handleOwnerSignIn = useCallback(async () => {
    setIsOwnerLoggingIn(true);
    setOwnerAuthError(null);
    try {
      const { user, accessToken } = await googleSignIn();
      setOwnerUser(user);
      setDriveToken(accessToken);
    } catch (err) {
      setOwnerAuthError(
        err instanceof Error
          ? err.message
          : 'Google girişi iptal edildi veya tarayıcı açılır pencereyi engelledi.'
      );
    } finally {
      setIsOwnerLoggingIn(false);
    }
  }, []);

  const handleOwnerLogout = useCallback(async () => {
    cameraManager.release();
    await logoutOwner();
    setDriveToken(null);
    setOwnerUser(null);
  }, []);

  return {
    isCheckingAuth,
    ownerUser,
    driveToken,
    setDriveToken,
    isOwnerLoggingIn,
    ownerAuthError,
    handleOwnerSignIn,
    handleOwnerLogout,
  };
}
