import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/auth-helpers';
import { createClient as createServerClient } from '@/lib/supabase/server';

const serviceSupabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

async function verifyAdmin(request: NextRequest): Promise<{ isAdmin: boolean; adminId?: string; error?: NextResponse }> {
  try {
    const sessionUser = await requireAuth(request);
    if (!sessionUser?.id) {
      return { isAdmin: false, error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
    }
    const ssrSupabase = createServerClient();
    const { data: profile, error } = await ssrSupabase
      .from('users')
      .select('id, is_admin')
      .eq('id', sessionUser.id)
      .maybeSingle();

    if (error || !profile || !profile.is_admin) {
      return { isAdmin: false, error: NextResponse.json({ error: 'Admin access required' }, { status: 403 }) };
    }
    return { isAdmin: true, adminId: profile.id };
  } catch (e: any) {
    return {
      isAdmin: false,
      error: NextResponse.json({ error: e?.message || 'Admin access required' }, { status: 403 }),
    };
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await verifyAdmin(request);
    if (admin.error) return admin.error;

    const { id } = await params;

    const { data: userDetails, error } = await serviceSupabase
      .from('users')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !userDetails) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    return NextResponse.json(userDetails);

  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error('Error in admin user details API:', error);
    return NextResponse.json({ error: 'Internal server error', details: errMsg }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await verifyAdmin(request);
    if (admin.error) return admin.error;

    const { id } = await params;
    const updateData = await request.json();

    const { data: updatedUser, error } = await serviceSupabase
      .from('users')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('Error updating user:', error);
      return NextResponse.json({ error: 'Failed to update user' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      user: updatedUser
    });

  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error('Error in admin update user API:', error);
    return NextResponse.json({ error: 'Internal server error', details: errMsg }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await verifyAdmin(request);
    if (admin.error) return admin.error;

    const { id } = await params;

    if (admin.adminId && admin.adminId === id) {
      return NextResponse.json({ error: 'You cannot delete your own account' }, { status: 400 });
    }

    const { data: targetUser, error: fetchError } = await serviceSupabase
      .from('users')
      .select('id, email, first_name, last_name, is_admin')
      .eq('id', id)
      .maybeSingle();

    if (fetchError || !targetUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    if (targetUser.is_admin && admin.adminId !== id) {
      const { data: admins, error: countErr } = await serviceSupabase
        .from('users')
        .select('id', { count: 'exact', head: false })
        .eq('is_admin', true);
      if (!countErr && Array.isArray(admins) && admins.length <= 1) {
        return NextResponse.json(
          { error: 'Cannot delete the last remaining admin account' },
          { status: 400 }
        );
      }
    }

    try {
      await serviceSupabase.auth.admin.deleteUser(id);
    } catch (authErr) {
      console.warn('Could not delete Supabase Auth user (may not exist):', authErr);
    }

    const { error: deleteError } = await serviceSupabase
      .from('users')
      .delete()
      .eq('id', id);

    if (deleteError) {
      console.error('Error deleting user profile row:', deleteError);
      return NextResponse.json(
        { error: 'Failed to delete user record', details: deleteError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'User deleted successfully',
      deleted_user_id: id,
    });

  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error('Error in admin delete user API:', error);
    return NextResponse.json({ error: 'Internal server error', details: errMsg }, { status: 500 });
  }
}
