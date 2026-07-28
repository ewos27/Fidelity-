import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/auth-helpers';
import { createClient as createServerClient } from '@/lib/supabase/server';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    const { user: sessionUser } = auth;

    const serverSupabase = await createServerClient();
    const { data: adminProfile, error: adminError } = await serverSupabase
      .from('users')
      .select('id, is_admin')
      .eq('id', sessionUser.id)
      .single();

    if (adminError || !adminProfile?.is_admin) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const adminUserId = adminProfile.id;

    // Fetch recent activities from multiple tables
    const [
      { data: recentUsers },
      { data: recentStakes },
      { data: recentInvestments },
      { data: recentWithdrawals },
      { data: recentRewards }
    ] = await Promise.all([
      // Recent user signups
      supabase
        .from('users')
        .select('id, email, first_name, last_name, created_at')
        .order('created_at', { ascending: false })
        .limit(5),
      
      // Recent stakes
      supabase
        .from('user_stakes')
        .select(`
          id, amount, apy, created_at,
          users!inner(email, first_name, last_name),
          staking_pools!inner(name)
        `)
        .order('created_at', { ascending: false })
        .limit(5),
      
      // Recent investments
      supabase
        .from('investments')
        .select(`
          id, amount, daily_return, created_at,
          users!inner(email, first_name, last_name),
          investment_plans!inner(name)
        `)
        .order('created_at', { ascending: false })
        .limit(5),
      
      // Recent withdrawals
      supabase
        .from('withdrawals')
        .select(`
          id, amount, method, status, created_at,
          users!inner(email, first_name, last_name)
        `)
        .order('created_at', { ascending: false })
        .limit(5),
      
      // Recent rewards
      supabase
        .from('rewards')
        .select(`
          id, type, amount, description, created_at,
          users!inner(email, first_name, last_name)
        `)
        .order('created_at', { ascending: false })
        .limit(5)
    ]);

    // Combine and format activities
    const activities: any[] = [];

    // Add user signups
    if (recentUsers) {
      recentUsers.forEach(user => {
        activities.push({
          id: user.id,
          type: 'user_signup',
          user: `${user.first_name} ${user.last_name}`,
          email: user.email,
          timestamp: user.created_at,
          status: 'completed'
        });
      });
    }

    // Add stakes
    if (recentStakes) {
      recentStakes.forEach(stake => {
        activities.push({
          id: stake.id,
          type: 'stake_created',
          user: `${stake.users?.[0]?.first_name ?? ''} ${stake.users?.[0]?.last_name ?? ''}`.trim() || 'Unknown',
          amount: stake.amount,
          pool: stake.staking_pools?.[0]?.name ?? 'Unknown Pool',
          timestamp: stake.created_at,
          status: 'completed'
        });
      });
    }

    // Add investments
    if (recentInvestments) {
      recentInvestments.forEach(investment => {
        activities.push({
          id: investment.id,
          type: 'investment_made',
          user: `${investment.users?.[0]?.first_name ?? ''} ${investment.users?.[0]?.last_name ?? ''}`.trim() || 'Unknown',
          amount: investment.amount,
          plan: investment.investment_plans?.[0]?.name ?? 'Unknown Plan',
          timestamp: investment.created_at,
          status: 'completed'
        });
      });
    }

    // Add withdrawals
    if (recentWithdrawals) {
      recentWithdrawals.forEach(withdrawal => {
        activities.push({
          id: withdrawal.id,
          type: 'withdrawal_requested',
          user: `${withdrawal.users?.[0]?.first_name ?? ''} ${withdrawal.users?.[0]?.last_name ?? ''}`.trim() || 'Unknown',
          amount: withdrawal.amount,
          method: withdrawal.method,
          timestamp: withdrawal.created_at,
          status: withdrawal.status
        });
      });
    }

    // Add rewards
    if (recentRewards) {
      recentRewards.forEach(reward => {
        activities.push({
          id: reward.id,
          type: 'reward_claimed',
          user: `${reward.users?.[0]?.first_name ?? ''} ${reward.users?.[0]?.last_name ?? ''}`.trim() || 'Unknown',
          amount: reward.amount,
          description: reward.description,
          timestamp: reward.created_at,
          status: (reward as any).status ?? 'completed'
        });
      });
    }

    // Sort by timestamp and return recent activities
    activities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    
    return NextResponse.json(activities.slice(0, 10));

  } catch (error) {
    console.error('Error in admin activity API:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
} 