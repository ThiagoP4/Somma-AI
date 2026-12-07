<script setup lang="ts">
  import { ref, onMounted, watch, computed } from 'vue';
  import { useRouter } from 'vue-router';
  import { supabase } from '../services/supabase';
  import { useFilterStore } from '../stores/useFilterStore';
  import { useProfileStore } from '../stores/useProfileStore';
  import { useFinanceStore } from '../stores/useFinanceStore';
  import { useCoupleStore } from '../stores/useCoupleStore';
  import { storeToRefs } from 'pinia';

  import {
    PhCurrencyDollar,
    PhTag,
    PhTrendUp,
    PhTrendDown,
    PhArrowRight,
    PhCreditCard,
    PhPulse,
    PhLightning,
    PhTrophy,
    PhSparkle
  } from '@phosphor-icons/vue';
  import { getCardLimit } from '../utils/cardLimits';

  import VueApexCharts from 'vue3-apexcharts';
  import type { ApexOptions } from 'apexcharts';

  const router = useRouter();
  const filterStore = useFilterStore();
  const profileStore = useProfileStore();
  const financeStore = useFinanceStore();
  const coupleStore = useCoupleStore();
  const { selectedMonth, selectedYear, filterMode, selectedCardIds } = storeToRefs(filterStore);
  const { monthNames } = filterStore;
  const { totalMonthIncome: totalIncomesMonth, monthInstallments: rawInstallmentsMonth } = storeToRefs(financeStore);

  const dashboardData = ref({
    total: 0,
    count: 0,
    ticketMedio: 0,
    trend: {
      status: 'stable',
      text: 'Analisando...',
      current: 0,
      last: 0
    },
    pieChart: {
      series: [] as number[],
      labels: [] as string[],
      colors: [] as string[]
    },
    lineChart: {
      series: [] as any[],
      categories: [] as string[]
    }
  });

  const pieSeries = ref<number[]>([]);

  const invoicePeriodText = computed(() => {
    if (filterMode.value !== 'invoice' || selectedCardIds.value.length === 0) return '';
    
    const selectedCards = profileStore.myCards.filter((c: any) =>
      selectedCardIds.value.includes(c.id_payment || c.idPayment)
    );
    if (selectedCards.length === 1) {
      const card = selectedCards[0];
      const day = card.closing_day || 1;
      const endDate = new Date(selectedYear.value, selectedMonth.value, day);
      const startDate = new Date(selectedYear.value, selectedMonth.value - 1, day + 1);
      
      return `Exibindo fatura de ${monthNames[selectedMonth.value]}: ${startDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} a ${endDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
    }
    
    return `Exibindo faturas de ${monthNames[selectedMonth.value]}`;
  });

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(value || 0);
  };

  const formatAxisDateBR = (raw: string) => {
    const clean = String(raw || '').trim();
    const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}`;
    return clean;
  };

  const getBankAccentColor = (bankName: string = '', isDirect = false) => {
    if (isDirect) return '#10B981';
    const name = bankName.toLowerCase();
    if (name.includes('nu')) return '#8B5CF6';
    if (name.includes('ita')) return 'linear-gradient(90deg, #3B82F6 0%, #F97316 100%)';
    if (name.includes('inter')) return '#F97316';
    if (name.includes('bradesco') || name.includes('santander')) return '#EF4444';
    if (name.includes('mercado')) return '#38BDF8';
    if (name.includes('c6') || name.includes('xp') || name.includes('black')) return '#94A3B8';
    return '#6366F1';
  };

  // === 1. SAÚDE DO ORÇAMENTO & SALDO LIVRE (BLINDADO PARA GASTO > 100% DA RENDA) ===
  const commitmentPct = computed(() => {
    if (totalIncomesMonth.value <= 0) return dashboardData.value.total > 0 ? 100 : 0;
    return Math.round((dashboardData.value.total / totalIncomesMonth.value) * 100);
  });

  const commitmentBarWidth = computed(() => Math.min(100, Math.max(0, commitmentPct.value)));

  const freeRatePct = computed(() => {
    if (totalIncomesMonth.value <= 0) return 0;
    return Math.max(0, 100 - commitmentPct.value);
  });

  const freeCashAmount = computed(() => {
    return totalIncomesMonth.value - dashboardData.value.total;
  });

  const formatSignedCurrency = (value: number) => {
    const abs = formatCurrency(Math.abs(value || 0));
    return value < 0 ? `− ${abs}` : abs;
  };

  // === 2. RITMO DIÁRIO REALIZADO + TENDÊNCIA COERENTE COM A MESMA DATA DE CORTE ===
  const burnRateStats = computed(() => {
    const daysInMonth = new Date(selectedYear.value, selectedMonth.value + 1, 0).getDate();
    const now = new Date();
    const isCurrentMonth = now.getFullYear() === selectedYear.value && now.getMonth() === selectedMonth.value;
    const elapsedDays = isCurrentMonth ? Math.max(1, now.getDate()) : daysInMonth;

    const pad = (n: number) => String(n).padStart(2, '0');
    const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    let realizedUntilToday = 0;
    let scheduledFuture = 0;
    let paidTotal = 0;
    let pendingTotal = 0;
    let maxDueDay = 0;

    for (const item of rawInstallmentsMonth.value) {
      const val = Number(item.value || 0);
      if (item.paid) paidTotal += val;
      else pendingTotal += val;

      const dueIso = String(item.dueDate || '').slice(0, 10);
      const dayMatch = dueIso.match(/^\d{4}-\d{2}-(\d{2})$/);
      if (dayMatch) {
        maxDueDay = Math.max(maxDueDay, Number(dayMatch[1]));
      }
      if (isCurrentMonth && dueIso && dueIso > todayIso) {
        scheduledFuture += val;
      } else {
        realizedUntilToday += val;
      }
    }

    const dailyAverage = realizedUntilToday > 0 ? realizedUntilToday / elapsedDays : 0;
    const projectedEndMonth = isCurrentMonth
      ? Math.round((realizedUntilToday + scheduledFuture + dailyAverage * Math.max(0, daysInMonth - elapsedDays)) * 100) / 100
      : dashboardData.value.total;

    return {
      dailyAverage,
      projectedEndMonth,
      realizedUntilToday,
      scheduledFuture,
      isCurrentMonth,
      elapsedDays,
      maxDueDay: maxDueDay || elapsedDays,
      daysInMonth,
      paidTotal,
      pendingTotal
    };
  });

  // Tendência comparando OS DOIS MESES ATÉ A MESMA DATA DE CORTE (100% alinhada com a linha tracejada da curva!)
  const paceTrend = computed(() => {
    const lastFull = Number(dashboardData.value.trend.last || 0);
    const stats = burnRateStats.value;

    if (lastFull <= 0) {
      return {
        status: 'stable' as const,
        text: '—',
        subtitle: 'Sem base no mês anterior'
      };
    }

    if (dashboardData.value.total <= 0) {
      return {
        status: 'stable' as const,
        text: '—',
        subtitle: `Mês anterior: ${formatCurrency(lastFull)}`
      };
    }

    // Se for mês passado/fechado, compara mês inteiro vs. mês inteiro
    if (!stats.isCurrentMonth) {
      const diffPct = ((dashboardData.value.total - lastFull) / lastFull) * 100;
      const rounded = Math.round(diffPct * 10) / 10;
      const sign = rounded > 0 ? '+' : '';
      return {
        status: rounded > 2 ? ('up' as const) : rounded < -2 ? ('down' as const) : ('stable' as const),
        text: `${sign}${String(rounded.toFixed(1)).replace('.', ',')}%`,
        subtitle: `Mês anterior: ${formatCurrency(lastFull)}`
      };
    }

    // No mês atual: usa a mesma data de corte do que está exibido na curva
    const useRealizedOnly = stats.realizedUntilToday > 0;
    const cutoffDay = useRealizedOnly ? stats.elapsedDays : Math.max(stats.elapsedDays, stats.maxDueDay);
    const currentCompared = useRealizedOnly ? stats.realizedUntilToday : dashboardData.value.total;
    const lastProportional = lastFull * (cutoffDay / stats.daysInMonth);

    if (lastProportional <= 0) {
      return { status: 'stable' as const, text: '0,0%', subtitle: `Até dia ${cutoffDay}` };
    }

    const diffPct = ((currentCompared - lastProportional) / lastProportional) * 100;
    const rounded = Math.round(diffPct * 10) / 10;
    const sign = rounded > 0 ? '+' : rounded < 0 ? '− ' : '';

    return {
      status: rounded > 2 ? ('up' as const) : rounded < -2 ? ('down' as const) : ('stable' as const),
      text: `${sign}${String(Math.abs(rounded).toFixed(1)).replace('.', ',')}%`,
      subtitle: `Até dia ${cutoffDay}: ${formatCurrency(currentCompared)} vs. ${formatCurrency(lastProportional)}`
    };
  });

  // === 2B. COMPOSIÇÃO POR CATEGORIA (AGRUPA EM "OUTRAS" SE > 6 CATEGORIAS) ===
  const categoryLegend = computed(() => {
    const labels = dashboardData.value.pieChart.labels || [];
    const series = pieSeries.value || [];
    const colors = dashboardData.value.pieChart.colors || [];
    const total = series.reduce((a, b) => a + Number(b || 0), 0) || 1;
    const sorted = labels
      .map((label, i) => {
        const value = Number(series[i] || 0);
        return {
          label,
          value,
          color: colors[i] || '#6366F1',
          percent: Math.round((value / total) * 100)
        };
      })
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);

    if (sorted.length <= 6) return sorted;
    const topFive = sorted.slice(0, 5);
    const restVal = Math.round(sorted.slice(5).reduce((acc, c) => acc + c.value, 0) * 100) / 100;
    return [
      ...topFive,
      {
        label: `Outras (${sorted.length - 5})`,
        value: restVal,
        color: '#64748B',
        percent: Math.round((restVal / total) * 100)
      }
    ];
  });

  const topCategory = computed(() => categoryLegend.value[0] || null);

  // === 3. CONCENTRAÇÃO DE GASTOS POR CARTÃO / MÉTODO ===
  const isDirectPayment = (payment: any): boolean => {
    if (!payment) return true;
    const mType = String(payment.method_type || '').trim().toLowerCase();
    const nick = String(payment.nickname || '').trim().toLowerCase();
    if (mType === 'pix' || mType === 'débito' || mType === 'debito') return true;
    if (!mType && (nick === 'pix' || nick.startsWith('pix '))) return true;
    return false;
  };

  const cardBreakdown = computed(() => {
    const map = new Map<string, { paymentId: number | null; paymentObj: any; nickname: string; bank: string; isDirect: boolean; total: number; count: number }>();

    rawInstallmentsMonth.value.forEach((item: any) => {
      const payment = item.fin_purchase?.usr_payment;
      const paymentId = Number(payment?.id_payment || item.fin_purchase?.payment_id || 0) || null;
      const nickname = payment?.nickname || 'Outros / À Vista';
      const bank = payment?.bank_name || 'Geral';
      const isDirect = isDirectPayment(payment);
      const prev = map.get(nickname) || { paymentId, paymentObj: payment, nickname, bank, isDirect, total: 0, count: 0 };
      prev.total += Number(item.value || 0);
      prev.count += 1;
      if (!prev.paymentId && paymentId) prev.paymentId = paymentId;
      map.set(nickname, prev);
    });

    const totalExp = dashboardData.value.total || 1;
    return Array.from(map.values())
      .map(c => {
        const limit = c.paymentObj ? getCardLimit(c.paymentObj) : 0;
        const limitPct = limit > 0 ? Math.min(999, Math.round((c.total / limit) * 100)) : null;
        return {
          ...c,
          color: getBankAccentColor(c.bank || c.nickname, c.isDirect),
          subtitleLabel: c.isDirect ? 'À vista (Pix/Débito)' : 'Cartão de Crédito',
          limitPct,
          percent: Math.round((c.total / totalExp) * 100)
        };
      })
      .sort((a, b) => b.total - a.total);
  });

  const openCardInvoiceInRecords = (paymentId: number | null, isDirect = false) => {
    if (!paymentId || isDirect) {
      filterStore.setFilterMode('month');
      router.push('/records');
      return;
    }
    filterStore.setFilterMode('invoice');
    selectedCardIds.value = [paymentId];
    router.push('/records');
  };

  // === 4. TOP MAIORES DESPESAS DO MÊS (PARETO REAL COM ACUMULADO) ===
  const topExpenses = computed(() => {
    const totalExp = dashboardData.value.total || 1;
    const sorted = [...rawInstallmentsMonth.value]
      .map((item: any) => {
        const p = item.fin_purchase || {};
        const suffix = p.total_installments > 1 ? ` (${item.installmentNumber}/${p.total_installments}x)` : '';
        return {
          id: item.idInstallment,
          title: `${p.title || 'Despesa'}${suffix}`,
          category: p.fin_category?.description || 'Geral',
          color: p.fin_category?.color || '#6366F1',
          card: p.usr_payment?.nickname || 'Direto',
          value: Number(item.value || 0),
          paid: Boolean(item.paid),
          sharePct: Math.round((Number(item.value || 0) / totalExp) * 100)
        };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 4);

    let cumulative = 0;
    return sorted.map((item) => {
      cumulative = Math.min(100, cumulative + item.sharePct);
      return {
        ...item,
        cumulativePct: cumulative
      };
    });
  });

  const paretoTotalPct = computed(() => {
    if (topExpenses.value.length === 0) return 0;
    return topExpenses.value[topExpenses.value.length - 1]!.cumulativePct;
  });

  const headerInsightText = computed(() => {
    if (dashboardData.value.total <= 0 || Number(dashboardData.value.trend.last || 0) <= 0) {
      return '';
    }
    const cleanPct = paceTrend.value.text.replace(/^[+−\-]\s*/, '');
    if (paceTrend.value.status === 'up') {
      return `Gastos ${cleanPct} acima do mesmo período do mês anterior`;
    }
    if (paceTrend.value.status === 'down') {
      return `Gastos ${cleanPct} abaixo do mesmo período do mês anterior`;
    }
    return 'Ritmo de gastos estável em relação ao mesmo período do mês anterior';
  });

  const pieOptions = ref<ApexOptions>({
    labels: [],
    colors: [],
    chart: { type: 'donut', fontFamily: 'Inter, sans-serif', background: 'transparent' },
    legend: { show: false },
    dataLabels: { enabled: false },
    stroke: { show: true, width: 2, colors: ['var(--bg-card)'] },
    tooltip: {
      theme: 'dark',
      y: {
        formatter: (val: number) => formatCurrency(val)
      }
    },
    plotOptions: {
      pie: {
        donut: {
          size: '73%',
          labels: {
            show: true,
            name: { color: 'var(--text-secondary)', fontSize: '12px' },
            value: {
              color: 'var(--text-primary)',
              fontWeight: 700,
              fontSize: '16px',
              formatter: (val: string) => formatCurrency(Number(val))
            },
            total: {
              show: true,
              label: 'Total',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              formatter: (w: any) =>
                formatCurrency(w.globals.seriesTotals.reduce((a: number, b: number) => a + b, 0))
            }
          }
        }
      }
    }
  });

  const lineOptions = ref<ApexOptions>({
    chart: { type: 'area', toolbar: { show: false }, fontFamily: 'Inter, sans-serif', background: 'transparent' },
    stroke: { curve: 'stepline', width: [2.5, 2], dashArray: [0, 5] },
    colors: ['#6366F1', '#94A3B8'],
    markers: { size: [4, 0], strokeWidth: 0, hover: { size: 6 } },
    fill: {
      type: ['gradient', 'solid'],
      opacity: [1, 0],
      gradient: { shadeIntensity: 1, opacityFrom: 0.28, opacityTo: 0.02, stops: [0, 92, 100] }
    },
    legend: { show: false },
    dataLabels: { enabled: false },
    xaxis: {
      categories: [],
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: {
        rotate: 0,
        hideOverlappingLabels: true,
        style: { colors: 'var(--text-secondary)', fontSize: '11px' },
        formatter: (val: string) => formatAxisDateBR(val)
      }
    },
    yaxis: {
      labels: {
        style: { colors: 'var(--text-secondary)', fontSize: '11px' },
        formatter: (val: number) => formatCurrency(val)
      }
    },
    grid: { show: true, borderColor: 'var(--border-color)', strokeDashArray: 4 },
    tooltip: {
      theme: 'dark',
      y: {
        formatter: (val: number) => formatCurrency(val)
      }
    }
  });

  const fetchData = async () => {
    try {
      if (profileStore.myCards.length === 0) {
        await profileStore.fetchProfileData();
      }
      await financeStore.fetchMonthTransactions({
        year: selectedYear.value,
        month: selectedMonth.value,
        filterMode: filterMode.value,
        selectedCardIds: selectedCardIds.value
      });

      const params: any = {
        p_month: selectedMonth.value + 1,
        p_year: selectedYear.value
      };

      if (filterMode.value === 'invoice') {
        if (selectedCardIds.value.length > 0) {
          params.p_card_ids = selectedCardIds.value;
        } else {
          dashboardData.value = {
            total: 0,
            count: 0,
            ticketMedio: 0,
            trend: { status: 'stable', text: 'Selecione um cartão', current: 0, last: 0 },
            pieChart: { series: [], labels: [], colors: [] },
            lineChart: { series: [], categories: [] }
          };
          pieSeries.value = [];
          return;
        }
      }

      if (coupleStore.isCoupleMode && coupleStore.activeCoupleId) {
        const items = rawInstallmentsMonth.value;
        const total = Math.round(items.reduce((acc, i) => acc + Number(i.value || 0), 0) * 100) / 100;
        const count = items.length;
        const ticketMedio = count > 0 ? Math.round((total / count) * 100) / 100 : 0;

        const prevStart = new Date(selectedYear.value, selectedMonth.value - 1, 1).toISOString().split('T')[0];
        const prevEnd = new Date(selectedYear.value, selectedMonth.value, 0).toISOString().split('T')[0];
        const { data: prevRows } = await supabase
          .from('fin_installment')
          .select('value, fin_purchase!inner(couple_id)')
          .eq('fin_purchase.couple_id', coupleStore.activeCoupleId)
          .gte('dueDate', prevStart)
          .lte('dueDate', prevEnd);
        const lastTotal = Math.round(((prevRows || []) as any[]).reduce((acc, r) => acc + Number(r.value || 0), 0) * 100) / 100;

        const catMap = new Map<string, { value: number; color: string }>();
        const fallbackPalette = ['#6366F1', '#8B5CF6', '#38BDF8', '#EC4899', '#10B981', '#F59E0B'];
        let cIdx = 0;
        for (const it of items) {
          const label = it.fin_purchase?.fin_category?.description || 'Outros';
          const color = it.fin_purchase?.fin_category?.color || fallbackPalette[cIdx++ % fallbackPalette.length]!;
          const prev = catMap.get(label);
          catMap.set(label, {
            value: Math.round(((prev?.value || 0) + Number(it.value || 0)) * 100) / 100,
            color: prev?.color || color
          });
        }
        const sortedCats = Array.from(catMap.entries()).sort((a, b) => b[1].value - a[1].value);
        const labels = sortedCats.map(([k]) => k);
        const series = sortedCats.map(([, v]) => v.value);
        const colors = sortedCats.map(([, v]) => v.color);

        dashboardData.value = {
          total,
          count,
          ticketMedio,
          trend: { status: 'stable', text: '—', current: total, last: lastTotal },
          pieChart: { series, labels, colors },
          lineChart: { series: [], categories: [] }
        };
        pieSeries.value = series;
        pieOptions.value = { ...pieOptions.value, labels, colors };
      } else {
        const { data, error } = await supabase.rpc('get_dashboard_data', params);

        if (error) throw error;
        
        const apiData = data;

        if (!apiData) return;
        
        dashboardData.value = {
          total: Number(apiData.total) || 0,
          count: Number(apiData.count) || 0,
          ticketMedio: Number(apiData.ticketMedio) || 0,
          trend: {
            status: apiData.trend?.status || 'stable',
            text: apiData.trend?.text || 'Sem dados',
            current: Number(apiData.trend?.current) || 0,
            last: Number(apiData.trend?.last) || 0
          },
          pieChart: { series: [], labels: [], colors: [] },
          lineChart: { series: [], categories: [] }
        };

        if (apiData.pieChart && apiData.pieChart.series) {
          pieSeries.value = apiData.pieChart.series;
          dashboardData.value.pieChart = {
            series: apiData.pieChart.series || [],
            labels: apiData.pieChart.labels || [],
            colors: apiData.pieChart.colors || []
          };
          pieOptions.value = {
            ...pieOptions.value,
            labels: apiData.pieChart.labels || [],
            colors: apiData.pieChart.colors || []
          };
        } else {
          pieSeries.value = [];
        }
      }

      // Constrói a curva de acumulação diretamente dos lançamentos do mês (garantindo que TODOS os dias até o último lançamento apareçam, terminando no total exato!)
      const dailyMap = new Map<string, number>();
      for (const item of rawInstallmentsMonth.value) {
        const dKey = String(item.dueDate || '').slice(0, 10);
        if (!dKey) continue;
        dailyMap.set(dKey, Math.round(((dailyMap.get(dKey) || 0) + Number(item.value || 0)) * 100) / 100);
      }

      const sortedDates = Array.from(dailyMap.keys()).sort();
      if (sortedDates.length > 0) {
        let running = 0;
        const accData = sortedDates.map((d) => {
          running = Math.round((running + (dailyMap.get(d) || 0)) * 100) / 100;
          return running;
        });

        const finalSeries: Array<{ name: string; data: number[] }> = [
          { name: 'Acumulado', data: accData }
        ];

        const lastMonthTotal = Number(dashboardData.value.trend?.last) || 0;
        if (lastMonthTotal > 0) {
          const daysInMonth = new Date(selectedYear.value, selectedMonth.value + 1, 0).getDate();
          const refData = sortedDates.map((catDate, idx) => {
            const m = catDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
            const dayNum = m ? Number(m[3]) : Math.round(((idx + 1) / sortedDates.length) * daysInMonth);
            return Math.round((lastMonthTotal * (dayNum / daysInMonth)) * 100) / 100;
          });
          finalSeries.push({ name: 'Ritmo mês anterior', data: refData });
        }

        dashboardData.value.lineChart.series = finalSeries;
        lineOptions.value = {
          ...lineOptions.value,
          xaxis: {
            ...lineOptions.value.xaxis,
            categories: sortedDates
          }
        };
      } else {
        dashboardData.value.lineChart.series = [];
      }
    } catch (error) {
      console.error('Erro ao buscar dados do dashboard:', error);
    }
  };

  watch([selectedMonth, selectedYear, filterMode, selectedCardIds, () => coupleStore.workspaceVersion], () => {
    fetchData();
  }, { deep: true });

  onMounted(() => {
    fetchData();
  });
</script>

<template>
  <div class="dashboard-page">
    <header class="page-header">
      <div>
        <h1>Análises</h1>
        <p v-if="!invoicePeriodText && headerInsightText" class="subtitle">{{ headerInsightText }}</p>
        <div v-else-if="invoicePeriodText" class="invoice-period-badge">
          <PhCreditCard :size="18" weight="fill" />
          <span>{{ invoicePeriodText }}</span>
        </div>
      </div>

      <button class="btn-secondary" @click="$router.push('/copilot')">
        <PhSparkle size="17" weight="fill" style="color: var(--primary-color)" />
        Pedir Diagnóstico à IA
      </button>
    </header>

    <!-- 1. LINHA DE KPIs PRINCIPAIS -->
    <section class="stats-overview">
      <div class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Total de Gastos</span>
          <div class="stat-icon icon-brand">
            <PhCurrencyDollar size="22" weight="bold" />
          </div>
        </div>
        <div class="stat-bottom">
          <p class="stat-value">{{ formatCurrency(dashboardData.total) }}</p>
          <span class="stat-helper">
            {{ formatCurrency(burnRateStats.paidTotal) }} pagos • {{ formatCurrency(burnRateStats.pendingTotal) }} pendentes
          </span>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Maior Categoria</span>
          <div class="stat-icon icon-info">
            <PhTag size="22" weight="bold" />
          </div>
        </div>
        <div class="stat-bottom">
          <p class="stat-value stat-value-text">{{ topCategory ? topCategory.label : 'Sem dados' }}</p>
          <span class="stat-helper" v-if="topCategory">
            {{ formatCurrency(topCategory.value) }} • {{ topCategory.percent }}% do mês
          </span>
          <span class="stat-helper" v-else>Nenhuma despesa categorizada</span>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Ritmo Diário</span>
          <div class="stat-icon icon-purple">
            <PhLightning size="22" weight="bold" />
          </div>
        </div>
        <div class="stat-bottom">
          <p class="stat-value" v-if="burnRateStats.realizedUntilToday > 0">
            {{ formatCurrency(burnRateStats.dailyAverage) }}<small class="unit-lbl">/dia</small>
          </p>
          <p class="stat-value" v-else>—</p>
          <span class="stat-helper" v-if="burnRateStats.realizedUntilToday > 0">
            Projeção fim do mês: {{ formatCurrency(burnRateStats.projectedEndMonth) }}
          </span>
          <span class="stat-helper" v-else-if="burnRateStats.scheduledFuture > 0">
            Nenhum gasto até hoje • {{ formatCurrency(burnRateStats.scheduledFuture) }} agendados
          </span>
          <span class="stat-helper" v-else>Nenhum gasto registrado no período</span>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Ritmo vs. Mês Anterior</span>
          <div class="stat-icon" :class="{
            'icon-danger': paceTrend.status === 'up',
            'icon-success': paceTrend.status === 'down',
            'icon-info': paceTrend.status === 'stable'
          }">
            <PhTrendUp size="22" weight="bold" v-if="paceTrend.status === 'up'" />
            <PhTrendDown size="22" weight="bold" v-else-if="paceTrend.status === 'down'" />
            <PhArrowRight size="22" weight="bold" v-else />
          </div>
        </div>
        <div class="stat-bottom">
          <p class="stat-value" :class="{
            'text-danger': paceTrend.status === 'up',
            'text-success': paceTrend.status === 'down'
          }">{{ paceTrend.text }}</p>
          <span class="stat-helper">{{ paceTrend.subtitle }}</span>
        </div>
      </div>
    </section>

    <!-- 2. TERMÔMETRO DE SAÚDE ORÇAMENTÁRIA (ENTRADAS DO MÊS VS SAÍDAS) -->
    <section class="budget-health-card">
      <div class="health-header">
        <div class="health-title-group">
          <div class="stat-icon icon-brand" style="width: 36px; height: 36px;">
            <PhPulse size="20" weight="bold" />
          </div>
          <div>
            <h2>Comprometimento da Renda do Mês</h2>
            <p>Base: receitas lançadas no mês ({{ formatCurrency(totalIncomesMonth) }}, sem saldo de reservas)</p>
          </div>
        </div>

        <div class="health-badges">
          <span class="h-badge" :class="commitmentPct <= 50 ? 'badge-good' : commitmentPct <= 80 ? 'badge-warn' : 'badge-bad'">
            {{ commitmentPct }}% comprometido
          </span>
          <span class="h-badge" :class="freeCashAmount < 0 ? 'badge-bad' : 'badge-save'">
            <template v-if="freeCashAmount >= 0">
              Livre: {{ freeRatePct }}% ({{ formatCurrency(freeCashAmount) }})
            </template>
            <template v-else>
              Déficit: {{ formatSignedCurrency(freeCashAmount) }}
            </template>
          </span>
        </div>
      </div>

      <div class="health-meter-track">
        <div
          class="health-meter-fill"
          :class="commitmentPct <= 50 ? 'fill-good' : commitmentPct <= 80 ? 'fill-warn' : 'fill-bad'"
          :style="{ width: commitmentBarWidth + '%' }"
        ></div>
        <div class="meter-marker" style="left: 50%" title="Regra 50/30/20: ideal destinar até 50% da renda para custos essenciais">
          <span>50% Essenciais</span>
        </div>
        <div class="meter-marker" style="left: 80%" title="Acima de 80% sobra menos de 20% da renda para poupança e metas">
          <span>80% Teto saudável</span>
        </div>
      </div>
    </section>

    <!-- 3. GRÁFICOS APEXCHARTS (CATEGORIAS & EVOLUÇÃO EM DEGRAUS) -->
    <section class="detailed-analytics">
      <div class="chart-wrapper">
        <div class="widget-header">
          <h2>Distribuição por Categoria</h2>
          <span class="widget-meta">{{ categoryLegend.length }} categorias</span>
        </div>
        <div v-if="pieSeries && pieSeries.length > 0" class="donut-rich-layout">
          <div class="donut-canvas">
            <VueApexCharts
              type="donut"
              width="275"
              height="275"
              :options="pieOptions"
              :series="pieSeries"
            />
          </div>
          <div class="donut-rich-legend">
            <div class="drl-item" v-for="cat in categoryLegend" :key="cat.label">
              <div class="drl-row">
                <div class="drl-left">
                  <span class="drl-dot" :style="{ backgroundColor: cat.color }"></span>
                  <span class="drl-name">{{ cat.label }}</span>
                </div>
                <div class="drl-right">
                  <strong class="legend-val">{{ formatCurrency(cat.value) }}</strong>
                  <span class="drl-pct">{{ cat.percent }}%</span>
                </div>
              </div>
              <div class="drl-bar-track">
                <div class="drl-bar-fill" :style="{ width: cat.percent + '%', backgroundColor: cat.color }"></div>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="no-data-message">
          <p>Sem dados registrados neste período.</p>
        </div>
      </div>
  
      <div class="chart-wrapper">
        <div class="widget-header">
          <div>
            <h2>Curva de Acumulação</h2>
            <span class="widget-sub">Mês atual vs. ritmo do mês anterior</span>
          </div>
          <div class="line-custom-legend">
            <span class="lcl-item"><i class="lcl-solid"></i>Acumulado</span>
            <span class="lcl-item"><i class="lcl-dashed"></i>Mês anterior</span>
          </div>
        </div>
        <div class="charts-placeholder">
          <VueApexCharts 
            v-if="dashboardData.lineChart && dashboardData.lineChart.series && dashboardData.lineChart.series.length > 0"
            type="area" 
            height="270" 
            :options="lineOptions" 
            :series="dashboardData.lineChart.series" />
          <div v-else class="no-data-message">
            <p>Sem dados registrados neste período.</p>
          </div>
        </div>
      </div>
    </section>

    <!-- 4. CONCENTRAÇÃO POR CARTÃO + MAIORES DESPESAS (PARETO REAL) -->
    <section class="deep-insights-grid">
      <div class="insight-card">
        <div class="widget-header">
          <div class="title-with-icon">
            <PhCreditCard size="19" weight="duotone" class="accent-ic" />
            <h2>Concentração por Cartão / Método</h2>
          </div>
          <span class="widget-meta">{{ cardBreakdown.length }} {{ cardBreakdown.length === 1 ? 'método' : 'métodos' }}</span>
        </div>

        <div class="card-breakdown-list" v-if="cardBreakdown.length > 0">
          <div
            class="cb-item clickable-card-row"
            v-for="c in cardBreakdown"
            :key="c.nickname"
            style="cursor: pointer; padding: 0.55rem 0.65rem; border-radius: 10px; transition: background-color 0.15s ease;"
            :title="c.isDirect ? 'Clique para abrir as movimentações do mês em Registros' : 'Clique para abrir a fatura deste cartão em Registros'"
            @click="openCardInvoiceInRecords(c.paymentId, c.isDirect)"
          >
            <div class="cb-top">
              <div class="cb-info">
                <strong>{{ c.nickname }}</strong>
                <span>
                  {{ c.subtitleLabel }} • {{ c.count }} {{ c.count === 1 ? 'compra' : 'compras' }}
                  <template v-if="c.limitPct !== null"> • {{ c.limitPct }}% do limite</template>
                </span>
              </div>
              <div class="cb-values">
                <strong>{{ formatCurrency(c.total) }}</strong>
                <span class="pct-pill">{{ c.percent }}%</span>
              </div>
            </div>
            <div class="cb-bar-track">
              <div class="cb-bar-fill" :style="{ width: c.percent + '%', background: c.color }"></div>
            </div>
          </div>
        </div>
        <div v-else class="empty-insight">
          Nenhuma compra vinculada a cartões neste período.
        </div>
      </div>

      <!-- Maiores Despesas (Pareto real com acumulado) -->
      <div class="insight-card">
        <div class="widget-header">
          <div class="title-with-icon">
            <PhTrophy size="19" weight="duotone" class="accent-ic" />
            <h2>Maiores Despesas (Pareto)</h2>
          </div>
          <span v-if="topExpenses.length > 0" class="widget-meta">
            {{ topExpenses.length }} compras = {{ paretoTotalPct }}% dos gastos
          </span>
        </div>

        <div class="top-expenses-list" v-if="topExpenses.length > 0">
          <div class="te-row" v-for="(item, idx) in topExpenses" :key="item.id || idx">
            <div class="te-rank">#{{ idx + 1 }}</div>
            <div class="te-main">
              <div class="te-title-row">
                <span class="te-title">{{ item.title }}</span>
                <span v-if="!item.paid" class="te-pending-pill">Pendente</span>
              </div>
              <div class="te-meta">
                <span class="te-cat-dot" :style="{ backgroundColor: item.color }"></span>
                <span>{{ item.category }}</span>
                <span>•</span>
                <span>{{ item.card }}</span>
              </div>
            </div>
            <div class="te-right">
              <strong class="te-val">{{ formatCurrency(item.value) }}</strong>
              <span class="te-share">
                {{ item.sharePct }}%<small class="te-cum"> (acum. {{ item.cumulativePct }}%)</small>
              </span>
            </div>
          </div>
        </div>
        <div v-else class="empty-insight">
          Sem despesas registradas para ranquear neste mês.
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
  .dashboard-page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .page-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .page-header h1 {
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text-primary);
    margin: 0 0 0.25rem 0;
  }

  .subtitle {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.925rem;
  }

  .invoice-period-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--info-bg);
    color: var(--info-color);
    padding: 0.4rem 1rem;
    border-radius: 99px;
    font-weight: 600;
    font-size: 0.85rem;
    margin-top: 0.5rem;
  }

  /* === 1. CARDS DE KPI === */
  .stats-overview {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 1.25rem;
  }

  .stat-card {
    background-color: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: 16px;
    padding: 1.35rem;
    box-shadow: var(--shadow-sm);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 0.9rem;
    min-width: 0;
    transition: transform 0.2s ease, box-shadow 0.2s ease;
  }

  .stat-card:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-md);
  }

  .stat-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
  }

  .stat-label {
    font-size: 0.825rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .stat-icon {
    width: 40px;
    height: 40px;
    border-radius: 11px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .icon-brand {
    background: var(--primary-subtle);
    color: var(--primary-color);
  }

  .icon-info {
    background: var(--info-bg);
    color: var(--info-color);
  }

  .icon-purple {
    background: var(--purple-bg);
    color: var(--purple-color);
  }

  .icon-success {
    background: var(--success-bg);
    color: var(--success-color);
  }

  .icon-danger {
    background: var(--danger-bg);
    color: var(--danger-color);
  }

  .stat-bottom {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .stat-value {
    font-size: 1.65rem;
    font-weight: 800;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
    font-feature-settings: "tnum";
  }

  .unit-lbl {
    font-size: 0.85rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .text-danger { color: var(--danger-text); }
  .text-success { color: var(--success-text); }

  .stat-helper {
    font-size: 0.76rem;
    color: var(--text-secondary);
    font-weight: 500;
  }

  /* === 2. TERMÔMETRO DE SAÚDE ORÇAMENTÁRIA === */
  .budget-health-card {
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: 16px;
    padding: 1.5rem;
    box-shadow: var(--shadow-sm);
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .health-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .health-title-group {
    display: flex;
    align-items: center;
    gap: 0.85rem;
  }

  .health-title-group h2 {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .health-title-group p {
    margin: 2px 0 0 0;
    font-size: 0.8rem;
    color: var(--text-secondary);
  }

  .health-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .h-badge {
    font-size: 0.76rem;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: 99px;
  }

  .badge-good {
    background: var(--success-bg);
    color: var(--success-text);
  }

  .badge-warn {
    background: rgba(245, 158, 11, 0.14);
    color: #F59E0B;
  }

  .badge-bad {
    background: var(--danger-bg);
    color: var(--danger-text);
  }

  .badge-save {
    background: var(--primary-subtle);
    color: var(--primary-color);
  }

  .health-meter-track {
    position: relative;
    width: 100%;
    height: 12px;
    background: var(--bg-elevated);
    border-radius: 99px;
    margin-bottom: 1rem;
  }

  .health-meter-fill {
    height: 100%;
    border-radius: 99px;
    transition: width 0.4s ease;
  }

  .fill-good { background: #10B981; }
  .fill-warn { background: linear-gradient(90deg, #F59E0B, #FB923C); }
  .fill-bad { background: linear-gradient(90deg, #F43F5E, #EF4444); }

  .meter-marker {
    position: absolute;
    top: -3px;
    bottom: -3px;
    width: 2px;
    background: var(--text-muted);
  }

  .meter-marker span {
    position: absolute;
    top: 18px;
    transform: translateX(-50%);
    font-size: 0.68rem;
    font-weight: 600;
    color: var(--text-muted);
    white-space: nowrap;
  }

  /* === 3. GRÁFICOS === */
  .detailed-analytics,
  .deep-insights-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 1.25rem;
  }

  .chart-wrapper,
  .insight-card {
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    color: var(--text-primary);
    box-shadow: var(--shadow-sm);
    padding: 1.5rem;
    border-radius: 16px;
    overflow: hidden;
    min-width: 0;
  }

  .widget-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1.25rem;
    gap: 0.5rem;
  }

  .widget-header h2 {
    font-size: 1.02rem;
    font-weight: 700;
    margin: 0;
    color: var(--text-primary);
  }

  .title-with-icon {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .accent-ic {
    color: var(--primary-color);
    flex-shrink: 0;
  }

  .widget-tag {
    font-size: 0.72rem;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--bg-elevated);
    color: var(--text-secondary);
    border: 1px solid var(--border-color);
  }

  /* === 4. INSIGHTS PROFUNDOS (CARTÕES & PARETO) === */
  .card-breakdown-list {
    display: flex;
    flex-direction: column;
    gap: 1.1rem;
  }

  .cb-item {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .cb-top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.5rem;
  }

  .cb-info {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .cb-info strong {
    font-size: 0.9rem;
    color: var(--text-primary);
  }

  .cb-info span {
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .cb-values {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .cb-values strong {
    font-size: 0.925rem;
    font-feature-settings: "tnum";
  }

  .pct-pill {
    font-size: 0.72rem;
    font-weight: 700;
    background: var(--primary-subtle);
    color: var(--primary-color);
    padding: 2px 7px;
    border-radius: 6px;
  }

  .cb-bar-track {
    width: 100%;
    height: 7px;
    background: var(--bg-elevated);
    border-radius: 99px;
    overflow: hidden;
  }

  .cb-bar-fill {
    height: 100%;
    background: var(--primary-gradient);
    border-radius: 99px;
    transition: width 0.3s ease;
  }

  /* Top Maiores Despesas */
  .top-expenses-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .te-row {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.8rem 0.95rem;
    border-radius: 12px;
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
  }

  .te-rank {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    background: var(--primary-subtle);
    color: var(--primary-color);
    font-weight: 800;
    font-size: 0.78rem;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .te-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .te-title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .te-meta {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.74rem;
    color: var(--text-secondary);
  }

  .te-cat-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .te-right {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    flex-shrink: 0;
  }

  .te-val {
    font-size: 0.9rem;
    font-weight: 700;
    font-feature-settings: "tnum";
  }

  .auto-insights-strip {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.7rem 1rem;
    border-radius: 12px;
    background: var(--bg-card);
    border: 1px solid var(--border-color);
  }

  .ais-icon {
    color: var(--primary-color);
    flex-shrink: 0;
  }

  .ais-items {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1.25rem;
    font-size: 0.84rem;
    color: var(--text-secondary);
  }

  .stat-value-text {
    font-size: 1.35rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .widget-meta {
    font-size: 0.76rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .donut-rich-layout {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 0.5rem 0;
  }

  .widget-sub {
    display: block;
    font-size: 0.74rem;
    color: var(--text-secondary);
    margin-top: 2px;
  }

  .line-custom-legend {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    flex-wrap: wrap;
  }

  .lcl-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.74rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .lcl-solid {
    width: 16px;
    height: 3px;
    border-radius: 99px;
    background: #6366F1;
    display: inline-block;
  }

  .lcl-dashed {
    width: 16px;
    height: 0;
    border-top: 2px dashed #94A3B8;
    display: inline-block;
  }

  .card-breakdown-list {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .donut-canvas {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .donut-rich-legend {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }

  .drl-item {
    display: flex;
    flex-direction: column;
    gap: 0.32rem;
  }

  .drl-bar-track {
    width: 100%;
    height: 4px;
    border-radius: 99px;
    background: var(--bg-elevated);
    overflow: hidden;
  }

  .drl-bar-fill {
    height: 100%;
    border-radius: 99px;
    transition: width 0.25s ease;
  }

  .drl-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    font-size: 0.84rem;
  }

  .drl-left {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .drl-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .drl-name {
    color: var(--text-primary);
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .drl-right {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
    font-feature-settings: "tnum";
  }

  .drl-pct {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-secondary);
    background: var(--bg-elevated);
    padding: 2px 6px;
    border-radius: 6px;
  }

  .te-title-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .te-pending-pill {
    font-size: 0.66rem;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 99px;
    background: rgba(245, 158, 11, 0.14);
    color: #F59E0B;
    flex-shrink: 0;
  }

  .te-cum {
    font-size: 0.7rem;
    color: var(--text-secondary);
    font-weight: 500;
  }

  .chart-wrapper,
  .insight-card {
    display: flex;
    flex-direction: column;
  }

  .meter-marker span {
    font-size: 0.82rem !important;
    color: var(--text-primary) !important;
    opacity: 0.82;
    font-weight: 600;
  }

  .te-share {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    font-weight: 600;
    font-feature-settings: "tnum";
  }

  @media (max-width: 720px) {
    .donut-rich-layout {
      flex-direction: column;
    }
    .donut-rich-legend {
      width: 100%;
    }
  }

  .empty-insight,
  .no-data-message {
    height: 240px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
    font-size: 0.875rem;
    background-color: var(--bg-hover);
    border: 1px dashed var(--border-color);
    border-radius: 12px;
  }

  @media (max-width: 1100px) {
    .stats-overview { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .detailed-analytics,
    .deep-insights-grid { grid-template-columns: minmax(0, 1fr); }
  }

  @media (max-width: 640px) {
    .stats-overview { 
      grid-template-columns: minmax(0, 1fr); 
      gap: 0.85rem;
    }
    .page-header h1 {
      font-size: 1.4rem;
    }
    .stat-value {
      font-size: 1.45rem;
    }
  }
</style>
