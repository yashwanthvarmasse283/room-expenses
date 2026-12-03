import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export type AppRole = 'admin' | 'user';

export interface Profile {
  id: string;
  user_id: string;
  name: string;
  email: string;
  admin_code: string | null;
  admin_id: string | null;
  approved: boolean;
  avatar_url: string | null;
  mobile_number: string | null;
  created_at: string;
  deactivated?: boolean;
  view_only?: boolean;
  blocked?: boolean;
  banned_until?: string | null;
  deleted_marker?: boolean;
  upi_id?: string | null;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: AppRole | null;
  loading: boolean;
  isViewOnly: boolean;
  login: (email: string, password: string) => Promise<string | null>;
  signupAdmin: (name: string, email: string, password: string, mobileNumber: string) => Promise<string | null>;
  signupUser: (name: string, email: string, password: string, adminCode: string, mobileNumber: string) => Promise<string | null>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = async (userId: string) => {
    const { data: profileData } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    const p: any = profileData;
    // Auto-logout if blocked, deactivated, or currently banned
    const banned = p?.banned_until && new Date(p.banned_until) > new Date();
    if (p && (p.deactivated || p.blocked || banned)) {
      await supabase.auth.signOut();
      setProfile(null);
      setRole(null);
      return;
    }

    setProfile(profileData as Profile | null);

    const { data: roleData } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();

    setRole((roleData?.role as AppRole) ?? null);
  };

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        
        if (session?.user) {
          setTimeout(() => {
            fetchProfile(session.user.id);
          }, 0);
        } else {
          setProfile(null);
          setRole(null);
        }
        setLoading(false);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user) await fetchProfile(user.id);
  }, [user]);

  const isViewOnly = profile?.view_only ?? false;

  const login = useCallback(async (email: string, password: string): Promise<string | null> => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return error.message;

    if (data.user) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('deactivated, blocked, banned_until')
        .eq('user_id', data.user.id)
        .maybeSingle();
      const p: any = prof;
      if (p?.blocked) {
        await supabase.auth.signOut();
        return 'Your account has been permanently blocked by the admin.';
      }
      if (p?.banned_until && new Date(p.banned_until) > new Date()) {
        const until = new Date(p.banned_until).toLocaleString();
        await supabase.auth.signOut();
        return `Your account is temporarily banned until ${until}.`;
      }
      if (p?.deactivated) {
        await supabase.auth.signOut();
        return 'Your account has been deactivated by the admin. Please contact your room admin.';
      }
    }
    return null;
  }, []);

  const signupAdmin = useCallback(async (name: string, email: string, password: string, mobileNumber: string): Promise<string | null> => {
    const redirectUrl = `${window.location.origin}/`;
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: { name },
      },
    });
    if (error) return error.message;
    if (!data.user) return 'Signup failed';

    const adminCode = data.user.id.slice(0, 8).toUpperCase();

    const { error: profileError } = await supabase
      .from('profiles')
      .update({ name, admin_code: adminCode, approved: true, mobile_number: mobileNumber })
      .eq('user_id', data.user.id);
    if (profileError) return profileError.message;

    const { error: roleError } = await supabase
      .from('user_roles')
      .insert({ user_id: data.user.id, role: 'admin' });
    if (roleError) return roleError.message;

    await fetchProfile(data.user.id);
    return null;
  }, []);

  const signupUser = useCallback(async (name: string, email: string, password: string, adminCode: string, mobileNumber: string): Promise<string | null> => {
    const normalizedCode = adminCode.trim();
    if (!normalizedCode) return 'Please enter a Room ID.';

    // Use SECURITY DEFINER RPC so anonymous users can validate Room ID before signing up
    const { data: adminProfileId, error: lookupError } = await supabase
      .rpc('lookup_admin_by_code', { _code: normalizedCode });

    if (lookupError) return `Room ID lookup failed: ${lookupError.message}`;
    if (!adminProfileId) return `Invalid Room ID "${normalizedCode}". Please double-check the code with your room admin.`;

    const redirectUrl = `${window.location.origin}/`;
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: { name },
      },
    });
    if (error) return error.message;
    if (!data.user) return 'Signup failed';

    const { error: profileError } = await supabase
      .from('profiles')
      .update({ name, admin_id: adminProfileId as string, approved: false, mobile_number: mobileNumber })
      .eq('user_id', data.user.id);
    if (profileError) return profileError.message;

    const { error: roleError } = await supabase
      .from('user_roles')
      .insert({ user_id: data.user.id, role: 'user' });
    if (roleError) return roleError.message;

    await supabase.auth.signOut();
    return null;
  }, []);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  return (
    <AuthContext.Provider value={{ user, session, profile, role, loading, isViewOnly, login, signupAdmin, signupUser, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};
