import { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import { 
  Search, 
  Loader2, 
  Download, 
  ArrowUpDown, 
  Calendar, 
  ChevronLeft, 
  ChevronRight, 
  ChevronsLeft, 
  ChevronsRight, 
  BarChart3, 
  FileSpreadsheet, 
  CheckCircle2, 
  Clock, 
  Layers, 
  GraduationCap, 
  ShieldCheck, 
  ArrowRight,
  X,
  TrendingUp,
  AlertCircle,
  Lock,
  Unlock,
  Eye,
  Filter,
  RefreshCw
} from 'lucide-react'
import toast from 'react-hot-toast'

const getScoreSummary = (item) => {
  if (!item) {
    return {
      attScore: null,
      attPresent: 0,
      attFilled: 0,
      knowAvg: null,
      knowCount: 0,
      pracAvg: null,
      pracCount: 0,
      isFilled: false
    }
  }

  const attendanceFields = [...Array(12)].map((_, i) => item[`att_${i + 1}`])
  const filledAttendance = attendanceFields.filter(v => v && v !== '')
  // HANYA 'O' (Hadir) yang dihitung hadir fisik (1 poin). 'I', 'S', 'A' bernilai 0 poin kehadiran
  const presentCount = filledAttendance.filter(v => v?.toUpperCase() === 'O').length
  const attScore = filledAttendance.length > 0 ? (presentCount / filledAttendance.length) * 100 : null

  const knowledge = [item.know_1, item.know_2, item.know_3]
    .filter(v => v !== null && v !== undefined && v !== '' && !isNaN(v))
    .map(v => Math.min(100, Math.max(0, parseFloat(v))))
  const knowAvg = knowledge.length > 0 ? knowledge.reduce((a, b) => a + b, 0) / knowledge.length : null

  const practices = [item.prac_1, item.prac_2, item.prac_3, item.prac_4, item.prac_5]
    .filter(v => v !== null && v !== undefined && v !== '' && !isNaN(v))
    .map(v => Math.min(100, Math.max(0, parseFloat(v))))
  const pracAvg = practices.length > 0 ? practices.reduce((a, b) => a + b, 0) / practices.length : null

  return {
    attScore,
    attPresent: presentCount,
    attFilled: filledAttendance.length,
    knowAvg,
    knowCount: knowledge.length,
    pracAvg,
    pracCount: practices.length,
    isFilled: filledAttendance.length > 0 || knowledge.length > 0 || practices.length > 0
  }
}

const formatSummaryNum = (val) => {
  if (val === null || val === undefined) return '-'
  return Number.isInteger(val) ? String(val) : Number(val).toFixed(1)
}

const calculateAverage = (item) => {
  const summary = getScoreSummary(item)
  let total = 0
  let activeCategories = 0
  if (summary.attScore !== null) {
    total += summary.attScore
    activeCategories++
  }
  if (summary.pracAvg !== null) {
    total += summary.pracAvg
    activeCategories++
  }
  if (summary.knowAvg !== null) {
    total += summary.knowAvg
    activeCategories++
  }
  return activeCategories > 0 ? total / activeCategories : 0
}

const isScoreFilled = (score) => {
  if (!score) return false
  return getScoreSummary(score).isFilled || (score.average_score > 0)
}

const getGradeStr = (score) => {
  if (!score || !isScoreFilled(score)) return '-'
  const avg = calculateAverage(score)
  if (avg >= 86) return 'A'
  if (avg >= 71) return 'B'
  return 'C'
}

export default function KoordinatorDashboard({ pageMode = 'dashboard' }) {
  const navigate = useNavigate()

  // Filter Utama: Tahun Ajaran Dropdown & Semester
  const [selectedYear, setSelectedYear] = useState('2026/2027')
  const [selectedSemester, setSelectedSemester] = useState('1')
  const [isSemester1Locked, setIsSemester1Locked] = useState(false)
  const [isSyncingSem2, setIsSyncingSem2] = useState(false)

  // Active View Tab: 'monitoring' (Monitoring Nilai) atau 'rekap' (Rekap Nilai Siswa)
  const [activeView, setActiveView] = useState(pageMode === 'rekap' ? 'rekap' : 'monitoring')

  useEffect(() => {
    if (pageMode === 'monitoring') setActiveView('monitoring')
    else if (pageMode === 'rekap') setActiveView('rekap')
  }, [pageMode])

  // Monitoring States
  const [monitoringStats, setMonitoringStats] = useState([])
  const [loadingMonitoring, setLoadingMonitoring] = useState(true)
  const [searchEkskul, setSearchEkskul] = useState('')

  // Modal Detail Nilai Siswa per Ekskul (3 kolom rangkuman: Kehadiran, Pengetahuan, Praktik)
  const [selectedEkskulDetail, setSelectedEkskulDetail] = useState(null)
  const [detailScores, setDetailScores] = useState([])
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailSearch, setDetailSearch] = useState('')
  const [detailClassFilter, setDetailClassFilter] = useState('all')
  const [detailStatusFilter, setDetailStatusFilter] = useState('all') // 'all' | 'filled' | 'empty'
  const [detailSort, setDetailSort] = useState({ key: 'class_name', direction: 'asc' })

  // Overview Stats
  const [summaryStats, setSummaryStats] = useState({
    totalStudents: 0,
    totalEkskuls: 0,
    completedEkskuls: 0,
    avgProgress: 0,
    loading: true
  })

  // Rekap Nilai States (Server-side Pagination: 10, 20, 50)
  const [studentsData, setStudentsData] = useState([])
  const [totalStudentsCount, setTotalStudentsCount] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [loadingRekap, setLoadingRekap] = useState(true)
  const [selectedClass, setSelectedClass] = useState('Semua Kelas')
  const [classes, setClasses] = useState(['Semua Kelas'])
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [sortConfig, setSortConfig] = useState({ key: 'class_name', direction: 'asc' })
  const [isExporting, setIsExporting] = useState(false)

  // Debounce search input for Rekap
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
      setPage(1)
    }, 400)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // Fetch lock status dari system_settings
  const fetchLockStatus = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', 'semester_lock')
        .maybeSingle()
      if (!error && data?.value) {
        setIsSemester1Locked(Boolean(data.value.semester_1_locked))
      }
    } catch (e) {}
  }, [])

  useEffect(() => {
    fetchLockStatus()
  }, [fetchLockStatus])

  // Toggle Kunci Nilai Semester 1
  const handleToggleLockSemester1 = async () => {
    const newStatus = !isSemester1Locked
    const confirmMsg = newStatus 
      ? 'Kunci nilai Semester 1? Seluruh nilai dan presensi Semester 1 akan dikunci sehingga pelatih tidak dapat mengubahnya lagi.' 
      : 'Buka kunci nilai Semester 1? Pelatih akan dapat mengubah kembali nilai Semester 1.'
    if (!window.confirm(confirmMsg)) return

    try {
      const { error } = await supabase.from('system_settings').upsert({
        key: 'semester_lock',
        value: { semester_1_locked: newStatus },
        updated_at: new Date().toISOString()
      })
      if (error) {
        if (error.message && error.message.includes('system_settings')) {
          throw new Error('Fitur Kunci Nilai membutuhkan tabel system_settings. Silakan jalankan script "update_presensi_and_realtime.sql" di Supabase SQL Editor.')
        }
        throw error
      }

      setIsSemester1Locked(newStatus)
      toast.success(newStatus ? 'Nilai Semester 1 berhasil dikunci' : 'Kunci nilai Semester 1 berhasil dibuka')
    } catch (err) {
      toast.error(err.message)
    }
  }

  // Sinkronisasi baris nilai Semester 2 bagi seluruh siswa pada Tahun Ajaran aktif (aman, tidak menimpa nilai yang sudah ada)
  const handleSyncSemester2 = async () => {
    if (!window.confirm(`Siapkan seluruh daftar siswa T.A. ${selectedYear} untuk penilaian Semester 2? Nilai Semester 2 yang sudah diisi tidak akan ditimpa.`)) return

    setIsSyncingSem2(true)
    toast.loading(`Menyiapkan data Semester 2 T.A. ${selectedYear}...`, { id: 'sync-sem2' })

    try {
      let allStudents = []
      let p = 0
      const batchSize = 1000
      let hasMore = true

      while (hasMore) {
        let query = supabase
          .from('students')
          .select('id, wajib_id, pilihan_1_id, pilihan_2_id, pilihan_3_id, sem2_pilihan_1_id, sem2_pilihan_2_id, sem2_pilihan_3_id')
          .order('id', { ascending: true })
          .range(p * batchSize, (p + 1) * batchSize - 1)

        if (selectedYear === '2025/2026') {
          query = query.or('academic_year.eq.2025/2026,academic_year.is.null')
        } else {
          query = query.eq('academic_year', selectedYear)
        }

        const { data, error } = await query
        if (error) throw error
        if (!data || data.length === 0) break
        allStudents = allStudents.concat(data)
        if (data.length < batchSize) hasMore = false
        p++
      }

      const sem2Map = new Map()
      allStudents.forEach(s => {
        const ekskulIds = [
          s.wajib_id,
          s.sem2_pilihan_1_id || s.pilihan_1_id,
          s.sem2_pilihan_2_id || s.pilihan_2_id,
          s.sem2_pilihan_3_id || s.pilihan_3_id
        ].filter(Boolean)

        ekskulIds.forEach(eid => {
          const key = `${s.id}_${eid}_2`
          if (!sem2Map.has(key)) {
            sem2Map.set(key, { student_id: s.id, extracurricular_id: eid, semester: 2 })
          }
        })
      })

      const sem2Rows = Array.from(sem2Map.values())
      const CHUNK = 200
      for (let i = 0; i < sem2Rows.length; i += CHUNK) {
        const chunk = sem2Rows.slice(i, i + CHUNK)
        const { error } = await supabase.from('scores').upsert(chunk, {
          onConflict: 'student_id,extracurricular_id,semester',
          ignoreDuplicates: true
        })
        if (error) throw error
      }

      toast.success(`Data Semester 2 siap! (${allStudents.length} siswa / ${sem2Rows.length} baris ekskul tersinkronisasi)`, { id: 'sync-sem2' })
      fetchMonitoringData()
      if (activeView === 'rekap' || pageMode === 'rekap') fetchRekapData()
    } catch (err) {
      console.error('Error syncing semester 2:', err)
      toast.error('Gagal menyiapkan data Semester 2: ' + err.message, { id: 'sync-sem2' })
    } finally {
      setIsSyncingSem2(false)
    }
  }

  // Fetch unique classes for selected academic year (dinormalisasi & urut 7A-9H)
  useEffect(() => {
    async function fetchClasses() {
      try {
        let allClassRows = []
        let p = 0
        const batchSize = 1000
        let hasMore = true

        while (hasMore) {
          let query = supabase
            .from('students')
            .select('class_name')
            .order('id', { ascending: true })
            .range(p * batchSize, (p + 1) * batchSize - 1)

          if (selectedYear === '2025/2026') {
            query = query.or('academic_year.eq.2025/2026,academic_year.is.null')
          } else {
            query = query.eq('academic_year', selectedYear)
          }

          const { data, error } = await query
          if (error || !data || data.length === 0) break
          allClassRows = allClassRows.concat(data)
          if (data.length < batchSize) hasMore = false
          p++
        }

        const sortedClasses = Array.from(
          new Set(allClassRows.map(s => s.class_name?.trim().toUpperCase()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }))

        setClasses(['Semua Kelas', ...sortedClasses])
      } catch (err) {
        console.error('Error fetching classes:', err)
      }
    }
    fetchClasses()
  }, [selectedYear])

  // Fetch Monitoring Progres per Ekskul & Summary Stats (Sesuai Semester Aktif)
  const fetchMonitoringData = useCallback(async () => {
    setLoadingMonitoring(true)
    setSummaryStats(prev => ({ ...prev, loading: true }))
    try {
      const { data: ekskuls, error: ekskulErr } = await supabase
        .from('extracurriculars')
        .select('*')
        .order('name')
      
      if (ekskulErr) throw ekskulErr
      if (!ekskuls) return

      let allScores = []
      let p = 0
      const batchSize = 1000
      let hasMore = true

      while (hasMore) {
        let query = supabase
          .from('scores')
          .select(`
            id, extracurricular_id, semester, average_score,
            att_1, att_2, att_3, att_4, att_5, att_6,
            att_7, att_8, att_9, att_10, att_11, att_12,
            prac_1, prac_2, prac_3, prac_4, prac_5,
            know_1, know_2, know_3,
            student:students!inner(academic_year)
          `)
          .order('id', { ascending: true })
          .range(p * batchSize, (p + 1) * batchSize - 1)

        if (selectedYear === '2025/2026') {
          query = query.or('academic_year.eq.2025/2026,academic_year.is.null', { foreignTable: 'student' })
        } else {
          query = query.eq('student.academic_year', selectedYear)
        }

        let { data, error } = await query

        if (error) {
          let fbQuery = supabase
            .from('scores')
            .select(`
              id, extracurricular_id, average_score,
              att_1, att_2, att_3, att_4, att_5, att_6,
              att_7, att_8, att_9, att_10, att_11, att_12,
              prac_1, prac_2, prac_3, prac_4, prac_5,
              know_1, know_2, know_3,
              student:students!inner(academic_year)
            `)
            .order('id', { ascending: true })
            .range(p * batchSize, (p + 1) * batchSize - 1)

          if (selectedYear === '2025/2026') {
            fbQuery = fbQuery.or('academic_year.eq.2025/2026,academic_year.is.null', { foreignTable: 'student' })
          } else {
            fbQuery = fbQuery.eq('student.academic_year', selectedYear)
          }

          const fbRes = await fbQuery
          data = fbRes.data
          error = fbRes.error
        }

        if (error || !data || data.length < batchSize) hasMore = false
        if (data) allScores = [...allScores, ...data]
        p++
      }

      // Filter scores sesuai semester yang dipilih (jika ada kolom semester)
      const semesterFilteredScores = allScores.filter(s => 
        s.semester === undefined || s.semester === null || s.semester === Number(selectedSemester)
      )

      let completedCount = 0
      let totalFilledAll = 0

      const statsPerEkskul = ekskuls.map(e => {
        const scoresThisEkskul = semesterFilteredScores.filter(s => s.extracurricular_id === e.id)
        const total = scoresThisEkskul.length
        const filled = scoresThisEkskul.filter(s => isScoreFilled(s)).length
        totalFilledAll += filled
        const progress = total > 0 ? (filled / total) * 100 : 0
        if (total > 0 && progress >= 100) completedCount++

        return {
          ...e,
          totalStudents: total,
          filledScores: filled,
          pendingScores: Math.max(0, total - filled),
          progress: progress
        }
      })

      let countQuery = supabase.from('students').select('*', { count: 'exact', head: true })
      if (selectedYear === '2025/2026') {
        countQuery = countQuery.or('academic_year.eq.2025/2026,academic_year.is.null')
      } else {
        countQuery = countQuery.eq('academic_year', selectedYear)
      }
      const { count: studentTotal } = await countQuery

      const overallProgress = semesterFilteredScores.length > 0 ? (totalFilledAll / semesterFilteredScores.length) * 100 : 0

      setMonitoringStats(statsPerEkskul)
      setSummaryStats({
        totalStudents: studentTotal || 0,
        totalEkskuls: ekskuls.length,
        completedEkskuls: completedCount,
        avgProgress: Math.round(overallProgress),
        loading: false
      })
    } catch (err) {
      console.error('Error fetching monitoring data:', err)
      toast.error('Gagal memuat monitoring progres: ' + err.message)
    } finally {
      setLoadingMonitoring(false)
      setSummaryStats(prev => ({ ...prev, loading: false }))
    }
  }, [selectedYear, selectedSemester])

  useEffect(() => {
    fetchMonitoringData()
  }, [fetchMonitoringData])

  // Fetch Detail Nilai Siswa untuk Modal Card Ekskul (Rangkuman 3 Kolom: Kehadiran, Pengetahuan, Praktik)
  const fetchEkskulDetailStudents = useCallback(async (ekskulObj, silent = false) => {
    if (!ekskulObj?.id) return
    if (!silent) setLoadingDetail(true)
    try {
      let allRows = []
      let p = 0
      const batchSize = 1000
      let hasMore = true

      while (hasMore) {
        let query = supabase
          .from('scores')
          .select(`
            id,
            student_id,
            extracurricular_id,
            semester,
            att_1, att_2, att_3, att_4, att_5, att_6,
            att_7, att_8, att_9, att_10, att_11, att_12,
            prac_1, prac_2, prac_3, prac_4, prac_5,
            know_1, know_2, know_3,
            average_score,
            updated_at,
            student:students!inner(
              id,
              name,
              gender,
              class_name,
              academic_year
            )
          `)
          .eq('extracurricular_id', ekskulObj.id)
          .eq('semester', Number(selectedSemester))
          .order('id', { ascending: true })
          .range(p * batchSize, (p + 1) * batchSize - 1)

        if (selectedYear === '2025/2026') {
          query = query.or('academic_year.eq.2025/2026,academic_year.is.null', { foreignTable: 'student' })
        } else {
          query = query.eq('student.academic_year', selectedYear)
        }

        let { data, error } = await query

        if (error) {
          let fbQuery = supabase
            .from('scores')
            .select(`
              id,
              student_id,
              extracurricular_id,
              att_1, att_2, att_3, att_4, att_5, att_6,
              att_7, att_8, att_9, att_10, att_11, att_12,
              prac_1, prac_2, prac_3, prac_4, prac_5,
              know_1, know_2, know_3,
              average_score,
              updated_at,
              student:students!inner(
                id,
                name,
                gender,
                class_name,
                academic_year
              )
            `)
            .eq('extracurricular_id', ekskulObj.id)
            .order('id', { ascending: true })
            .range(p * batchSize, (p + 1) * batchSize - 1)

          if (selectedYear === '2025/2026') {
            fbQuery = fbQuery.or('academic_year.eq.2025/2026,academic_year.is.null', { foreignTable: 'student' })
          } else {
            fbQuery = fbQuery.eq('student.academic_year', selectedYear)
          }

          const fbRes = await fbQuery
          data = fbRes.data
          error = fbRes.error
        }

        if (error) throw error
        if (!data || data.length === 0) break
        allRows = allRows.concat(data)
        if (data.length < batchSize) hasMore = false
        p++
      }

      setDetailScores(allRows)
    } catch (err) {
      console.error('Error fetching ekskul detail:', err)
      toast.error('Gagal memuat detail nilai ekskul: ' + err.message)
    } finally {
      if (!silent) setLoadingDetail(false)
    }
  }, [selectedYear, selectedSemester])

  const openEkskulDetail = (ekskulItem) => {
    setSelectedEkskulDetail(ekskulItem)
    setDetailSearch('')
    setDetailClassFilter('all')
    setDetailStatusFilter('all')
    setDetailSort({ key: 'class_name', direction: 'asc' })
    fetchEkskulDetailStudents(ekskulItem)
  }

  const closeEkskulDetail = () => {
    setSelectedEkskulDetail(null)
    setDetailScores([])
  }

  // Muat ulang modal detail otomatis bila Tahun Ajaran atau Semester diubah saat modal terbuka
  useEffect(() => {
    if (selectedEkskulDetail) {
      fetchEkskulDetailStudents(selectedEkskulDetail)
    }
  }, [selectedYear, selectedSemester]) // eslint-disable-line react-hooks/exhaustive-deps

  // Tutup modal dengan tombol Escape
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && selectedEkskulDetail) {
        closeEkskulDetail()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedEkskulDetail])

  // Daftar kelas unik di dalam modal detail ekskul (urut 7A-9H)
  const detailAvailableClasses = useMemo(() => {
    return Array.from(
      new Set(detailScores.map(r => r.student?.class_name?.trim().toUpperCase()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }))
  }, [detailScores])

  // Data siswa di dalam modal setelah filter & sort
  const filteredDetailScores = useMemo(() => {
    const q = detailSearch.trim().toLowerCase()
    const filtered = detailScores.filter(row => {
      const name = (row.student?.name || '').toLowerCase()
      const cls = (row.student?.class_name || '').trim().toUpperCase()
      if (q && !name.includes(q) && !cls.toLowerCase().includes(q)) return false
      if (detailClassFilter !== 'all' && cls !== detailClassFilter) return false
      const filled = isScoreFilled(row)
      if (detailStatusFilter === 'filled' && !filled) return false
      if (detailStatusFilter === 'empty' && filled) return false
      return true
    })

    return [...filtered].sort((a, b) => {
      const clsA = (a.student?.class_name || '').trim().toUpperCase()
      const clsB = (b.student?.class_name || '').trim().toUpperCase()
      const nameA = (a.student?.name || '').trim()
      const nameB = (b.student?.name || '').trim()

      if (detailSort.key === 'name') {
        const cmp = nameA.localeCompare(nameB, 'id', { sensitivity: 'base' })
        return detailSort.direction === 'asc' ? cmp : -cmp
      } else {
        const clsCmp = clsA.localeCompare(clsB, 'id', { numeric: true, sensitivity: 'base' })
        if (clsCmp !== 0) return detailSort.direction === 'asc' ? clsCmp : -clsCmp
        return nameA.localeCompare(nameB, 'id', { sensitivity: 'base' })
      }
    })
  }, [detailScores, detailSearch, detailClassFilter, detailStatusFilter, detailSort])

  const requestDetailSort = (key) => {
    setDetailSort(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }))
  }

  // Fetch Rekap Nilai Siswa (Server-side Pagination: 10, 20, 50)
  const fetchRekapData = useCallback(async () => {
    setLoadingRekap(true)
    try {
      const from = (page - 1) * pageSize
      const to = from + pageSize - 1

      // Coba query lengkap dengan dukungan ekskul semester 2 (Opsi B)
      let query = supabase
        .from('students')
        .select(`
          id,
          name,
          gender,
          class_name,
          academic_year,
          wajib:extracurriculars!wajib_id(id, name),
          pilihan1:extracurriculars!pilihan_1_id(id, name),
          pilihan2:extracurriculars!pilihan_2_id(id, name),
          pilihan3:extracurriculars!pilihan_3_id(id, name),
          sem2_pilihan1:extracurriculars!sem2_pilihan_1_id(id, name),
          sem2_pilihan2:extracurriculars!sem2_pilihan_2_id(id, name),
          sem2_pilihan3:extracurriculars!sem2_pilihan_3_id(id, name),
          scores(*)
        `, { count: 'exact' })

      if (selectedYear === '2025/2026') {
        query = query.or('academic_year.eq.2025/2026,academic_year.is.null')
      } else {
        query = query.eq('academic_year', selectedYear)
      }

      if (selectedClass !== 'Semua Kelas') {
        query = query.ilike('class_name', selectedClass)
      }

      if (debouncedSearch.trim()) {
        query = query.ilike('name', `%${debouncedSearch.trim()}%`)
      }

      if (sortConfig.key === 'class_name') {
        query = query
          .order('class_name', { ascending: sortConfig.direction === 'asc' })
          .order('name', { ascending: true })
      } else {
        query = query.order('name', { ascending: sortConfig.direction === 'asc' })
      }

      query = query.range(from, to)

      let { data, count, error } = await query

      // Fallback jika skema database (kolom sem2 atau relasi) belum ada di remote database
      if (error) {
        let fallbackQuery = supabase
          .from('students')
          .select(`
            id,
            name,
            gender,
            class_name,
            academic_year,
            wajib:extracurriculars!wajib_id(id, name),
            pilihan1:extracurriculars!pilihan_1_id(id, name),
            pilihan2:extracurriculars!pilihan_2_id(id, name),
            pilihan3:extracurriculars!pilihan_3_id(id, name),
            scores(*)
          `, { count: 'exact' })

        if (selectedYear === '2025/2026') {
          fallbackQuery = fallbackQuery.or('academic_year.eq.2025/2026,academic_year.is.null')
        } else {
          fallbackQuery = fallbackQuery.eq('academic_year', selectedYear)
        }
        if (selectedClass !== 'Semua Kelas') {
          fallbackQuery = fallbackQuery.ilike('class_name', selectedClass)
        }
        if (debouncedSearch.trim()) {
          fallbackQuery = fallbackQuery.ilike('name', `%${debouncedSearch.trim()}%`)
        }
        fallbackQuery = fallbackQuery.range(from, to)
        const res = await fallbackQuery
        data = res.data
        count = res.count
        error = res.error
      }

      if (error) throw error

      setStudentsData(data || [])
      setTotalStudentsCount(count || 0)
    } catch (err) {
      console.error('Error fetching rekap data:', err)
      toast.error('Gagal mengambil data rekap: ' + err.message)
    } finally {
      setLoadingRekap(false)
    }
  }, [selectedYear, selectedSemester, selectedClass, debouncedSearch, page, pageSize, sortConfig])

  useEffect(() => {
    if (activeView === 'rekap' || pageMode === 'rekap') {
      fetchRekapData()
    }
  }, [fetchRekapData, activeView, pageMode])

  // Supabase Realtime Listener (Debounce 1.5 detik agar efisien dan tidak spam query)
  useEffect(() => {
    let timer = null
    const handleRealtimeChange = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        fetchMonitoringData()
        fetchLockStatus()
        if (activeView === 'rekap' || pageMode === 'rekap') {
          fetchRekapData()
        }
        if (selectedEkskulDetail) {
          fetchEkskulDetailStudents(selectedEkskulDetail, true)
        }
      }, 1500)
    }

    const channel = supabase
      .channel('koordinator-dashboard-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'scores' },
        handleRealtimeChange
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'students' },
        handleRealtimeChange
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'extracurriculars' },
        handleRealtimeChange
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system_settings' },
        handleRealtimeChange
      )
      .subscribe()

    return () => {
      if (timer) clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [fetchMonitoringData, fetchRekapData, fetchLockStatus, fetchEkskulDetailStudents, activeView, pageMode, selectedEkskulDetail])

  // Resolusi pilihan ekskul siswa sesuai semester (Mendukung Opsi B: Boleh Ganti Ekskul di Sem. 2)
  const getStudentEkskulPilihan = (student, index) => {
    if (selectedSemester === '2') {
      const sem2Ekskul = student[`sem2_pilihan${index}`]
      if (sem2Ekskul && sem2Ekskul.id) return sem2Ekskul
    }
    return student[`pilihan${index}`]
  }

  // Ambil baris score yang sesuai dengan ekskul dan semester aktif
  const getScoreForEkskul = (student, ekskulId) => {
    if (!ekskulId || !student.scores) return null
    return student.scores.find(s => 
      s.extracurricular_id === ekskulId && 
      (s.semester === undefined || s.semester === null || s.semester === Number(selectedSemester))
    )
  }

  // Export Rekap Nilai ke Excel (Per Sheet per Kelas, urut kelas 7A-9H & alfabet nama siswa A-Z)
  const exportToExcel = async () => {
    setIsExporting(true)
    try {
      let allStudents = []
      let p = 0
      const batchSize = 1000
      let hasMore = true

      while (hasMore) {
        let query = supabase
          .from('students')
          .select(`
            id,
            name,
            gender,
            class_name,
            academic_year,
            wajib:extracurriculars!wajib_id(id, name),
            pilihan1:extracurriculars!pilihan_1_id(id, name),
            pilihan2:extracurriculars!pilihan_2_id(id, name),
            pilihan3:extracurriculars!pilihan_3_id(id, name),
            sem2_pilihan1:extracurriculars!sem2_pilihan_1_id(id, name),
            sem2_pilihan2:extracurriculars!sem2_pilihan_2_id(id, name),
            sem2_pilihan3:extracurriculars!sem2_pilihan_3_id(id, name),
            scores(*)
          `)
          .order('id', { ascending: true })
          .range(p * batchSize, (p + 1) * batchSize - 1)

        if (selectedYear === '2025/2026') {
          query = query.or('academic_year.eq.2025/2026,academic_year.is.null')
        } else {
          query = query.eq('academic_year', selectedYear)
        }

        if (selectedClass !== 'Semua Kelas') {
          query = query.ilike('class_name', selectedClass)
        }

        if (debouncedSearch.trim()) {
          query = query.ilike('name', `%${debouncedSearch.trim()}%`)
        }

        let { data: batchData, error } = await query

        // Fallback jika skema database (kolom sem2 atau relasi) belum ada di remote database
        if (error) {
          let fallbackQuery = supabase
            .from('students')
            .select(`
              id, name, gender, class_name, academic_year,
              wajib:extracurriculars!wajib_id(id, name),
              pilihan1:extracurriculars!pilihan_1_id(id, name),
              pilihan2:extracurriculars!pilihan_2_id(id, name),
              pilihan3:extracurriculars!pilihan_3_id(id, name),
              scores(*)
            `)
            .order('id', { ascending: true })
            .range(p * batchSize, (p + 1) * batchSize - 1)

          if (selectedYear === '2025/2026') fallbackQuery = fallbackQuery.or('academic_year.eq.2025/2026,academic_year.is.null')
          else fallbackQuery = fallbackQuery.eq('academic_year', selectedYear)
          if (selectedClass !== 'Semua Kelas') fallbackQuery = fallbackQuery.ilike('class_name', selectedClass)
          if (debouncedSearch.trim()) fallbackQuery = fallbackQuery.ilike('name', `%${debouncedSearch.trim()}%`)

          const res = await fallbackQuery
          batchData = res.data
          error = res.error
        }

        if (error) throw error
        if (!batchData || batchData.length === 0) break
        allStudents = allStudents.concat(batchData)
        if (batchData.length < batchSize) hasMore = false
        p++
      }

      if (allStudents.length === 0) {
        toast.error('Tidak ada data siswa untuk diekspor.')
        return
      }

      // Kelompokkan siswa berdasarkan kelas (dinormalisasi huruf besar agar 8a & 8A masuk 1 sheet)
      const groupedByClass = new Map()
      allStudents.forEach(s => {
        const normalizedClass = (s.class_name || 'Tanpa Kelas').trim().toUpperCase()
        if (!groupedByClass.has(normalizedClass)) {
          groupedByClass.set(normalizedClass, [])
        }
        groupedByClass.get(normalizedClass).push(s)
      })

      // Urutkan nama kelas secara natural (7A-7H, 8A-8H, 9A-9H)
      const sortedClassKeys = Array.from(groupedByClass.keys()).sort((a, b) =>
        a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
      )

      const wb = XLSX.utils.book_new()
      const usedSheetNames = new Set()

      const colWidths = [
        { wch: 5 },  // No
        { wch: 30 }, // Nama Lengkap Siswa
        { wch: 5 },  // JK
        { wch: 8 },  // Kelas
        { wch: 13 }, // Tahun Ajaran
        { wch: 12 }, // Semester
        { wch: 18 }, // Ekskul Wajib
        { wch: 11 }, // Nilai Wajib
        { wch: 20 }, // Ekskul Pilihan 1
        { wch: 14 }, // Nilai Pilihan 1
        { wch: 20 }, // Ekskul Pilihan 2
        { wch: 14 }, // Nilai Pilihan 2
        { wch: 20 }, // Ekskul Pilihan 3
        { wch: 14 }  // Nilai Pilihan 3
      ]

      sortedClassKeys.forEach(clsKey => {
        // Urutkan siswa secara alfabet A-Z berdasarkan Nama Lengkap di setiap sheet kelas
        const studentsInClass = groupedByClass.get(clsKey).sort((a, b) =>
          (a.name || '').trim().localeCompare((b.name || '').trim(), 'id', { sensitivity: 'base' })
        )

        const sheetRows = studentsInClass.map((s, idx) => {
          const p1 = getStudentEkskulPilihan(s, 1)
          const p2 = getStudentEkskulPilihan(s, 2)
          const p3 = getStudentEkskulPilihan(s, 3)

          return {
            'No': idx + 1,
            'Nama Lengkap Siswa': s.name,
            'JK': s.gender || '-',
            'Kelas': clsKey,
            'Tahun Ajaran': s.academic_year || selectedYear,
            'Semester': `Semester ${selectedSemester}`,
            'Ekskul Wajib': s.wajib?.name || '-',
            'Nilai Wajib': getGradeStr(getScoreForEkskul(s, s.wajib?.id)),
            'Ekskul Pilihan 1': p1?.name || '-',
            'Nilai Pilihan 1': getGradeStr(getScoreForEkskul(s, p1?.id)),
            'Ekskul Pilihan 2': p2?.name || '-',
            'Nilai Pilihan 2': getGradeStr(getScoreForEkskul(s, p2?.id)),
            'Ekskul Pilihan 3': p3?.name || '-',
            'Nilai Pilihan 3': getGradeStr(getScoreForEkskul(s, p3?.id)),
          }
        })

        // Buat nama sheet valid (maks 31 karakter, tanpa karakter terlarang Excel)
        const baseName = clsKey === 'TANPA KELAS' ? 'Tanpa Kelas' : `Kelas ${clsKey}`
        let safeSheetName = baseName.replace(/[\\/?*[\]:]/g, '-').slice(0, 31)
        let suffix = 2
        while (usedSheetNames.has(safeSheetName.toLowerCase())) {
          safeSheetName = `${baseName.slice(0, 27)} (${suffix++})`
        }
        usedSheetNames.add(safeSheetName.toLowerCase())

        const ws = XLSX.utils.json_to_sheet(sheetRows)
        ws['!cols'] = colWidths
        XLSX.utils.book_append_sheet(wb, ws, safeSheetName)
      })

      const safeYear = selectedYear.replace('/', '-')
      const safeClass = selectedClass.replace(/\s+/g, '_')
      const fileName = `Rekap_Nilai_${safeClass}_TA_${safeYear}_Sem_${selectedSemester}.xlsx`
      
      XLSX.writeFile(wb, fileName)
      toast.success(`Berhasil mengekspor ${allStudents.length} siswa ke dalam ${sortedClassKeys.length} sheet kelas (Sem. ${selectedSemester})`)
    } catch (err) {
      console.error('Error exporting rekap:', err)
      toast.error('Gagal mengekspor data: ' + err.message)
    } finally {
      setIsExporting(false)
    }
  }

  const requestSort = (key) => {
    let direction = 'asc'
    if (sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc'
    setSortConfig({ key, direction })
    setPage(1)
  }

  const handleYearChange = (year) => {
    setSelectedYear(year)
    setPage(1)
  }

  const handleSemesterChange = (semester) => {
    setSelectedSemester(semester)
    setPage(1)
  }

  const filteredMonitoringStats = monitoringStats.filter(e => 
    e.name.toLowerCase().includes(searchEkskul.toLowerCase())
  )

  const totalPages = Math.ceil(totalStudentsCount / pageSize) || 1

  const showMonitoring = pageMode === 'monitoring' || (pageMode === 'dashboard' && activeView === 'monitoring')
  const showRekap = pageMode === 'rekap' || (pageMode === 'dashboard' && activeView === 'rekap')

  return (
    <div className="space-y-6">
      {/* Header / Welcome Banner */}
      {pageMode === 'dashboard' ? (
        <div className="relative overflow-hidden bg-gradient-to-r from-primary-700 via-primary-600 to-indigo-800 rounded-3xl p-6 sm:p-8 text-white shadow-xl shadow-primary-900/10">
          <div className="relative z-10 max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/10 backdrop-blur-md rounded-full text-xs font-semibold mb-3 border border-white/15">
              <ShieldCheck size={14} className="text-blue-300" />
              <span>Role: Koordinator Ekstrakurikuler</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Dashboard Koordinator</h1>
            <p className="text-white/80 text-xs sm:text-sm mt-1.5 leading-relaxed">
              Pusat kendali dan evaluasi seluruh ekstrakurikuler. Pantau kelengkapan nilai seluruh ekskul serta cetak rekapitulasi nilai siswa per kelas secara terpadu.
            </p>
          </div>

          {/* Decorative elements */}
          <div className="absolute -right-10 -bottom-10 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />
          <div className="absolute right-40 -top-20 w-44 h-44 bg-blue-400/20 rounded-full blur-2xl pointer-events-none" />
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-800 tracking-tight">
              {pageMode === 'monitoring'
                ? `Monitoring Nilai Ekskul (Sem. ${selectedSemester})`
                : `Rekap Nilai Siswa (Sem. ${selectedSemester})`}
            </h1>
            <p className="text-slate-500 text-xs sm:text-sm mt-0.5">
              {pageMode === 'monitoring'
                ? 'Klik kartu masing-masing ekstrakurikuler untuk melihat detail rangkuman nilai Kehadiran, Pengetahuan, dan Praktik.'
                : 'Rekapitulasi nilai ekstrakurikuler siswa per kelas dengan ekspor Excel otomatis per sheet kelas (urut alfabet nama).'}
            </p>
          </div>
        </div>
      )}

      {/* Filter Utama: Dropdown Tahun Ajaran, Semester Filter, & Kunci Nilai */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Dropdown Tahun Ajaran */}
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <Calendar size={16} className="text-primary-600 shrink-0" />
            <label className="text-xs font-bold text-slate-600 uppercase tracking-wider shrink-0">
              Tahun Ajaran:
            </label>
            <select
              value={selectedYear}
              onChange={(e) => handleYearChange(e.target.value)}
              className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
            >
              <option value="2026/2027">2026/2027</option>
              <option value="2025/2026">2025/2026</option>
              <option value="2027/2028">2027/2028</option>
            </select>
          </div>

          {/* Filter Semester */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
            <button
              onClick={() => handleSemesterChange('1')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                selectedSemester === '1'
                  ? 'bg-primary-600 text-white shadow-sm font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Semester 1 (Ganjil)</span>
              {isSemester1Locked && <Lock size={12} className={selectedSemester === '1' ? 'text-white' : 'text-amber-600'} />}
            </button>
            <button
              onClick={() => handleSemesterChange('2')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                selectedSemester === '2'
                  ? 'bg-primary-600 text-white shadow-sm font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semester 2 (Genap)
            </button>
          </div>
        </div>

        {/* Tombol Aksi: Siapkan Sem. 2 (khusus saat Sem. 2 aktif) & Kunci Nilai Semester 1 */}
        <div className="flex flex-wrap items-center gap-2.5">
          {selectedSemester === '2' && (
            <button
              onClick={handleSyncSemester2}
              disabled={isSyncingSem2}
              className="btn bg-primary-50 hover:bg-primary-100 text-primary-700 border border-primary-200 flex items-center gap-1.5 text-xs font-bold py-2 px-3.5 rounded-xl transition-all shadow-sm disabled:opacity-60"
              title="Lengkapi seluruh daftar siswa Tahun Ajaran ini agar muncul di penilaian Semester 2 tanpa menimpa nilai yang sudah diisi"
            >
              {isSyncingSem2 ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              <span>{isSyncingSem2 ? 'Menyiapkan...' : 'Siapkan Data Sem. 2'}</span>
            </button>
          )}

          <button
            onClick={handleToggleLockSemester1}
            className={`btn flex items-center gap-1.5 text-xs font-bold py-2 px-3.5 rounded-xl transition-all shadow-sm ${
              isSemester1Locked 
                ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-200' 
                : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90'
            }`}
            title={isSemester1Locked ? 'Klik untuk membuka kunci Semester 1' : 'Klik untuk mengunci nilai Semester 1'}
          >
            {isSemester1Locked ? <Lock size={15} /> : <Unlock size={15} />}
            <span>{isSemester1Locked ? 'Nilai Sem. 1 Terkunci' : 'Kunci Nilai Sem. 1'}</span>
          </button>
        </div>
      </div>

      {/* Quick Statistics Strip & Main Navigation Card Buttons (Hanya pada tampilan Dashboard Utama) */}
      {pageMode === 'dashboard' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Siswa Aktif</p>
                <p className="text-xl sm:text-2xl font-black text-slate-800 mt-1">
                  {summaryStats.loading ? '...' : summaryStats.totalStudents}
                </p>
                <span className="text-[10px] sm:text-[11px] text-primary-600 font-semibold bg-primary-50 px-2 py-0.5 rounded-md mt-1.5 inline-block">
                  T.A. {selectedYear}
                </span>
              </div>
              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-primary-50 text-primary-600 rounded-2xl flex items-center justify-center shrink-0">
                <GraduationCap size={22} />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider">Ekskul Lengkap</p>
                <p className="text-xl sm:text-2xl font-black text-emerald-600 mt-1">
                  {summaryStats.loading ? '...' : summaryStats.completedEkskuls}
                  <span className="text-xs font-bold text-slate-400 ml-1">/ {summaryStats.totalEkskuls}</span>
                </p>
                <span className="text-[10px] sm:text-[11px] text-emerald-600 font-semibold bg-emerald-50 px-2 py-0.5 rounded-md mt-1.5 inline-block">
                  Sem. {selectedSemester} Selesai
                </span>
              </div>
              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center shrink-0">
                <CheckCircle2 size={22} />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider">Rata-rata Progres</p>
                <p className="text-xl sm:text-2xl font-black text-blue-600 mt-1">
                  {summaryStats.loading ? '...' : `${summaryStats.avgProgress}%`}
                </p>
                <span className="text-[10px] sm:text-[11px] text-blue-600 font-semibold bg-blue-50 px-2 py-0.5 rounded-md mt-1.5 inline-block">
                  Sem. {selectedSemester}
                </span>
              </div>
              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center shrink-0">
                <TrendingUp size={22} />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Ekskul</p>
                <p className="text-xl sm:text-2xl font-black text-slate-800 mt-1">
                  {summaryStats.loading ? '...' : summaryStats.totalEkskuls}
                </p>
                <span className="text-[10px] sm:text-[11px] text-purple-600 font-semibold bg-purple-50 px-2 py-0.5 rounded-md mt-1.5 inline-block">
                  Wajib & Pilihan
                </span>
              </div>
              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-purple-50 text-purple-600 rounded-2xl flex items-center justify-center shrink-0">
                <Layers size={22} />
              </div>
            </div>
          </div>

          {/* Main Navigation Card Buttons */}
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-800 tracking-tight mb-3">
              Akses Cepat Menu Koordinator
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              {/* Card Button 1: Monitoring Nilai */}
              <div 
                onClick={() => navigate('/koordinator/monitoring')}
                className="group bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 hover:border-primary-400 shadow-sm hover:shadow-xl transition-all duration-300 cursor-pointer flex flex-col justify-between hover:bg-primary-50/15"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center transition-all duration-300 shadow-sm bg-primary-50 text-primary-600 group-hover:scale-110 group-hover:bg-primary-600 group-hover:text-white">
                      <BarChart3 size={24} />
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-primary-50 text-primary-700 border-primary-100">
                      Monitoring
                    </span>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-slate-800 group-hover:text-primary-600 transition-colors">
                    Monitoring Nilai Ekskul (Sem. {selectedSemester})
                  </h3>
                  <p className="text-slate-500 text-xs mt-1.5 leading-relaxed">
                    Pantau status pengisian nilai dan klik setiap ekskul untuk melihat detail rangkuman Kehadiran, Pengetahuan, dan Praktik.
                  </p>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-primary-600 font-bold text-xs">
                  <span>Buka Monitoring Nilai Ekskul</span>
                  <div className="w-7 h-7 rounded-full bg-primary-50 group-hover:bg-primary-600 group-hover:text-white flex items-center justify-center transition-all duration-300 group-hover:translate-x-1">
                    <ArrowRight size={14} />
                  </div>
                </div>
              </div>

              {/* Card Button 2: Rekap Nilai Siswa */}
              <div 
                onClick={() => navigate('/koordinator/rekap')}
                className="group bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 hover:border-indigo-400 shadow-sm hover:shadow-xl transition-all duration-300 cursor-pointer flex flex-col justify-between hover:bg-indigo-50/15"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center transition-all duration-300 shadow-sm bg-indigo-50 text-indigo-600 group-hover:scale-110 group-hover:bg-indigo-600 group-hover:text-white">
                      <FileSpreadsheet size={24} />
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-indigo-50 text-indigo-700 border-indigo-100">
                      Rekapitulasi
                    </span>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-slate-800 group-hover:text-indigo-600 transition-colors">
                    Rekap Nilai Siswa (Sem. {selectedSemester})
                  </h3>
                  <p className="text-slate-500 text-xs mt-1.5 leading-relaxed">
                    Akses laporan lengkap nilai ekskul wajib dan pilihan siswa per kelas, dilengkapi filter dan ekspor Excel per sheet per kelas.
                  </p>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-indigo-600 font-bold text-xs">
                  <span>Buka Rekap Nilai Siswa</span>
                  <div className="w-7 h-7 rounded-full bg-indigo-50 group-hover:bg-indigo-600 group-hover:text-white flex items-center justify-center transition-all duration-300 group-hover:translate-x-1">
                    <ArrowRight size={14} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Content Area */}
      <div id="koordinator-content-area" className="pt-2">
        {/* VIEW 1: MONITORING PROGRES EKSKUL */}
        {showMonitoring && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-800">Progres Penilaian Ekstrakurikuler</h3>
                <p className="text-xs text-slate-500">
                  Klik kartu ekskul untuk melihat detail nilai siswa (Kehadiran, Pengetahuan, Praktik) • T.A. {selectedYear} • Sem. {selectedSemester}.
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                <input
                  type="text"
                  placeholder="Cari ekstrakurikuler..."
                  className="input-field pl-10 py-1.5 text-xs w-full"
                  value={searchEkskul}
                  onChange={(e) => setSearchEkskul(e.target.value)}
                />
                {searchEkskul && (
                  <button 
                    onClick={() => setSearchEkskul('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            {loadingMonitoring ? (
              <div className="p-16 text-center text-slate-400 flex flex-col items-center gap-3 bg-white rounded-2xl border border-slate-200/80">
                <Loader2 className="animate-spin text-primary-600" size={32} />
                <p className="text-xs font-medium">Memuat progres ekstrakurikuler (Sem. {selectedSemester})...</p>
              </div>
            ) : filteredMonitoringStats.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredMonitoringStats.map((item) => {
                  const percent = Math.round(item.progress)
                  const isComplete = percent >= 100 && item.totalStudents > 0
                  const isStarted = percent > 0 && !isComplete

                  return (
                    <div 
                      key={item.id}
                      onClick={() => openEkskulDetail(item)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          openEkskulDetail(item)
                        }
                      }}
                      className="group bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 hover:border-primary-400 shadow-sm hover:shadow-lg transition-all cursor-pointer flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-sm font-bold text-slate-800 group-hover:text-primary-600 transition-colors truncate" title={item.name}>
                            {item.name}
                          </h4>
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-md shrink-0 ${
                            isComplete 
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                              : isStarted 
                              ? 'bg-blue-50 text-blue-700 border border-blue-200' 
                              : 'bg-slate-100 text-slate-600'
                          }`}>
                            {isComplete ? 'Selesai' : isStarted ? 'Sedang Berjalan' : 'Belum Diisi'}
                          </span>
                        </div>

                        {/* Progress Bar */}
                        <div className="mt-3">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-slate-500 font-semibold">Progres Penilaian</span>
                            <span className="font-black text-slate-800">{percent}%</span>
                          </div>
                          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div 
                              className={`h-full transition-all duration-500 ${
                                isComplete 
                                  ? 'bg-emerald-500' 
                                  : percent > 50 
                                  ? 'bg-blue-500' 
                                  : percent > 0 
                                  ? 'bg-amber-500' 
                                  : 'bg-slate-300'
                              }`}
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100">
                        <div className="grid grid-cols-3 text-center text-xs">
                          <div>
                            <p className="text-[10px] text-slate-400 font-semibold">Total Siswa</p>
                            <p className="font-bold text-slate-800 mt-0.5">{item.totalStudents}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-emerald-600 font-semibold">Dinilai</p>
                            <p className="font-bold text-emerald-700 mt-0.5">{item.filledScores}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-amber-600 font-semibold">Belum</p>
                            <p className="font-bold text-amber-700 mt-0.5">{item.pendingScores}</p>
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-slate-100/80 flex items-center justify-between text-[11px] font-bold text-slate-400 group-hover:text-primary-600 transition-colors">
                          <span className="inline-flex items-center gap-1.5">
                            <Eye size={13} />
                            <span>Lihat Detail Nilai Siswa</span>
                          </span>
                          <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="p-16 text-center text-slate-400 bg-white rounded-2xl border border-slate-200/80">
                <p className="text-sm font-bold text-slate-600">Ekstrakurikuler tidak ditemukan</p>
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: REKAPITULASI NILAI SISWA */}
        {showRekap && (
          <div className="space-y-4">
            {/* Control Bar: Class Filter, Search, Rows per page & Export */}
            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                {/* Filter Kelas */}
                <select
                  value={selectedClass}
                  onChange={(e) => {
                    setSelectedClass(e.target.value)
                    setPage(1)
                  }}
                  className="input-field py-1.5 px-3 text-xs font-bold text-slate-800 bg-slate-50 w-auto min-w-[130px]"
                >
                  {classes.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>

                {/* Search Input */}
                <div className="relative w-full sm:w-60">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                  <input
                    type="text"
                    placeholder="Cari nama siswa..."
                    className="input-field pl-9 py-1.5 text-xs w-full"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                  {searchTerm && (
                    <button 
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3 text-xs">
                {/* Rows per page */}
                <div className="flex items-center gap-1.5 text-slate-500">
                  <span>Tampilkan:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value))
                      setPage(1)
                    }}
                    className="input-field py-1 px-2 text-xs w-16 font-bold"
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                  <span>baris</span>
                </div>

                {/* Ekspor Excel */}
                <button
                  onClick={exportToExcel}
                  disabled={isExporting}
                  className="btn bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex items-center gap-1.5 text-xs font-bold py-1.5 px-3 rounded-xl disabled:opacity-50"
                >
                  {isExporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  <span>{isExporting ? 'Mengekspor...' : 'Ekspor Excel'}</span>
                </button>
              </div>
            </div>

            {/* Compact Rekap Table */}
            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
              {loadingRekap ? (
                <div className="p-16 text-center text-slate-400 flex flex-col items-center gap-3">
                  <Loader2 className="animate-spin text-primary-600" size={32} />
                  <p className="text-xs font-medium">Memuat data rekapitulasi nilai (Sem. {selectedSemester})...</p>
                </div>
              ) : studentsData.length > 0 ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="table-modern w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50/80 border-b border-slate-100 font-bold text-slate-600">
                          <th className="w-10 text-center py-2 px-1">No</th>
                          <th 
                            className="cursor-pointer hover:text-primary-600 transition-colors py-2 px-2.5 min-w-[150px]"
                            onClick={() => requestSort('name')}
                          >
                            <div className="flex items-center gap-1">Nama Siswa <ArrowUpDown size={11} /></div>
                          </th>
                          <th 
                            className="w-16 text-center cursor-pointer hover:text-primary-600 transition-colors py-2 px-1"
                            onClick={() => requestSort('class_name')}
                          >
                            <div className="flex items-center justify-center gap-1">Kelas <ArrowUpDown size={11} /></div>
                          </th>
                          <th className="py-2 px-2 text-indigo-700 bg-indigo-50/40">Ekskul Wajib</th>
                          <th className="py-2 px-2 text-amber-700 bg-amber-50/40">Pilihan 1</th>
                          <th className="py-2 px-2 text-teal-700 bg-teal-50/40">Pilihan 2</th>
                          <th className="py-2 px-2 text-rose-700 bg-rose-50/40">Pilihan 3</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {studentsData.map((student, idx) => {
                          const p1 = getStudentEkskulPilihan(student, 1)
                          const p2 = getStudentEkskulPilihan(student, 2)
                          const p3 = getStudentEkskulPilihan(student, 3)

                          const sWajib = getScoreForEkskul(student, student.wajib?.id)
                          const sP1 = getScoreForEkskul(student, p1?.id)
                          const sP2 = getScoreForEkskul(student, p2?.id)
                          const sP3 = getScoreForEkskul(student, p3?.id)

                          const gWajib = getGradeStr(sWajib)
                          const gP1 = getGradeStr(sP1)
                          const gP2 = getGradeStr(sP2)
                          const gP3 = getGradeStr(sP3)

                          return (
                            <tr key={student.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="text-center text-slate-400 font-medium py-2 px-1">
                                {(page - 1) * pageSize + idx + 1}
                              </td>
                              <td className="font-bold text-slate-800 py-2 px-2.5 truncate max-w-[170px]" title={student.name}>
                                {student.name}
                              </td>
                              <td className="text-center font-bold text-slate-600 py-2 px-1">
                                {student.class_name}
                              </td>

                              {/* Wajib */}
                              <td className="py-2 px-2">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate max-w-[120px] text-slate-700 font-medium" title={student.wajib?.name}>
                                    {student.wajib?.name || '-'}
                                  </span>
                                  {gWajib !== '-' ? (
                                    <span className={`w-5 h-5 rounded flex items-center justify-center font-black text-[10px] shrink-0 ${
                                      gWajib === 'A' ? 'bg-emerald-100 text-emerald-700' :
                                      gWajib === 'B' ? 'bg-blue-100 text-blue-700' : 'bg-rose-100 text-rose-700'
                                    }`}>
                                      {gWajib}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300 text-[11px]">-</span>
                                  )}
                                </div>
                              </td>

                              {/* Pilihan 1 */}
                              <td className="py-2 px-2">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate max-w-[120px] text-slate-700 font-medium" title={p1?.name}>
                                    {p1?.name || '-'}
                                  </span>
                                  {gP1 !== '-' ? (
                                    <span className={`w-5 h-5 rounded flex items-center justify-center font-black text-[10px] shrink-0 ${
                                      gP1 === 'A' ? 'bg-emerald-100 text-emerald-700' :
                                      gP1 === 'B' ? 'bg-blue-100 text-blue-700' : 'bg-rose-100 text-rose-700'
                                    }`}>
                                      {gP1}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300 text-[11px]">-</span>
                                  )}
                                </div>
                              </td>

                              {/* Pilihan 2 */}
                              <td className="py-2 px-2">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate max-w-[120px] text-slate-700 font-medium" title={p2?.name}>
                                    {p2?.name || '-'}
                                  </span>
                                  {gP2 !== '-' ? (
                                    <span className={`w-5 h-5 rounded flex items-center justify-center font-black text-[10px] shrink-0 ${
                                      gP2 === 'A' ? 'bg-emerald-100 text-emerald-700' :
                                      gP2 === 'B' ? 'bg-blue-100 text-blue-700' : 'bg-rose-100 text-rose-700'
                                    }`}>
                                      {gP2}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300 text-[11px]">-</span>
                                  )}
                                </div>
                              </td>

                              {/* Pilihan 3 */}
                              <td className="py-2 px-2">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate max-w-[120px] text-slate-700 font-medium" title={p3?.name}>
                                    {p3?.name || '-'}
                                  </span>
                                  {gP3 !== '-' ? (
                                    <span className={`w-5 h-5 rounded flex items-center justify-center font-black text-[10px] shrink-0 ${
                                      gP3 === 'A' ? 'bg-emerald-100 text-emerald-700' :
                                      gP3 === 'B' ? 'bg-blue-100 text-blue-700' : 'bg-rose-100 text-rose-700'
                                    }`}>
                                      {gP3}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300 text-[11px]">-</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Server-side Pagination Controls */}
                  <div className="p-3 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
                    <div>
                      Menampilkan <strong className="text-slate-800">{(page - 1) * pageSize + 1}</strong> - <strong className="text-slate-800">{Math.min(page * pageSize, totalStudentsCount)}</strong> dari <strong className="text-slate-800">{totalStudentsCount}</strong> siswa ({selectedClass} • T.A. {selectedYear} • Sem. {selectedSemester})
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setPage(1)}
                        disabled={page === 1}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                        title="Halaman Pertama"
                      >
                        <ChevronsLeft size={15} />
                      </button>
                      <button
                        onClick={() => setPage(p => Math.max(1, p - 1))}
                        disabled={page === 1}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                        title="Halaman Sebelumnya"
                      >
                        <ChevronLeft size={15} />
                      </button>

                      <div className="px-3 py-1 font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg">
                        {page} / {totalPages}
                      </div>

                      <button
                        onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                        disabled={page === totalPages}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                        title="Halaman Berikutnya"
                      >
                        <ChevronRight size={15} />
                      </button>
                      <button
                        onClick={() => setPage(totalPages)}
                        disabled={page === totalPages}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                        title="Halaman Terakhir"
                      >
                        <ChevronsRight size={15} />
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-16 text-center text-slate-400">
                  <p className="text-sm font-bold text-slate-600">Data rekapitulasi belum tersedia</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Pastikan siswa telah terdaftar pada Tahun Ajaran {selectedYear} di menu Management Data Siswa.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal Detail Nilai Siswa per Ekskul (3 Kolom Rangkuman: Kehadiran, Pengetahuan, Praktik) */}
      {selectedEkskulDetail && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={closeEkskulDetail}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-4xl max-h-[88vh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-5 sm:p-6 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-primary-50/40 flex items-start justify-between gap-4 shrink-0">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="px-2.5 py-0.5 bg-primary-100 text-primary-700 rounded-full text-[10px] font-black uppercase tracking-wider">
                    Detail Nilai Ekskul
                  </span>
                  <span className="px-2 py-0.5 bg-white border border-slate-200 text-slate-600 rounded-full text-[10px] font-bold">
                    T.A. {selectedYear} • Sem. {selectedSemester}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-slate-800 tracking-tight">
                  {selectedEkskulDetail.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Rangkuman nilai siswa: <strong className="text-slate-700">Kehadiran</strong>, <strong className="text-slate-700">Pengetahuan</strong>, dan <strong className="text-slate-700">Praktik</strong>.
                </p>
              </div>

              <button
                onClick={closeEkskulDetail}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-white rounded-xl transition-all border border-transparent hover:border-slate-200"
                title="Tutup"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Mini Control Bar */}
            <div className="px-5 py-3.5 border-b border-slate-100 bg-white flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
                {/* Search Siswa */}
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                  <input
                    type="text"
                    placeholder="Cari nama atau kelas..."
                    className="input-field pl-9 py-1.5 text-xs w-full"
                    value={detailSearch}
                    onChange={(e) => setDetailSearch(e.target.value)}
                  />
                  {detailSearch && (
                    <button
                      onClick={() => setDetailSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Filter Kelas */}
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 sm:w-36">
                  <Filter size={12} className="text-primary-600 shrink-0" />
                  <select
                    value={detailClassFilter}
                    onChange={(e) => setDetailClassFilter(e.target.value)}
                    className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer w-full"
                  >
                    <option value="all">Semua Kelas</option>
                    {detailAvailableClasses.map(cls => (
                      <option key={cls} value={cls}>Kelas {cls}</option>
                    ))}
                  </select>
                </div>

                {/* Filter Status */}
                <select
                  value={detailStatusFilter}
                  onChange={(e) => setDetailStatusFilter(e.target.value)}
                  className="input-field py-1.5 px-2.5 text-xs font-bold text-slate-700 bg-slate-50 sm:w-36"
                >
                  <option value="all">Semua Status</option>
                  <option value="filled">Sudah Dinilai</option>
                  <option value="empty">Belum Dinilai</option>
                </select>
              </div>

              <div className="text-[11px] font-semibold text-slate-500 text-right shrink-0">
                Menampilkan <strong className="text-slate-800">{filteredDetailScores.length}</strong> dari <strong className="text-slate-800">{detailScores.length}</strong> siswa
              </div>
            </div>

            {/* Modal Table Body */}
            <div className="flex-1 overflow-y-auto">
              {loadingDetail ? (
                <div className="p-16 text-center text-slate-400 flex flex-col items-center gap-3">
                  <Loader2 className="animate-spin text-primary-600" size={28} />
                  <p className="text-xs font-medium">Memuat detail nilai {selectedEkskulDetail.name}...</p>
                </div>
              ) : filteredDetailScores.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="table-modern w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100 font-bold text-slate-600">
                        <th className="w-12 text-center py-2.5 px-2">No</th>
                        <th
                          className="cursor-pointer hover:text-primary-600 transition-colors py-2.5 px-3"
                          onClick={() => requestDetailSort('name')}
                        >
                          <div className="flex items-center gap-1">
                            Nama Siswa <ArrowUpDown size={11} />
                          </div>
                        </th>
                        <th
                          className="w-20 text-center cursor-pointer hover:text-primary-600 transition-colors py-2.5 px-2"
                          onClick={() => requestDetailSort('class_name')}
                        >
                          <div className="flex items-center justify-center gap-1">
                            Kelas <ArrowUpDown size={11} />
                          </div>
                        </th>
                        <th className="w-32 text-center py-2.5 px-2 bg-emerald-50/40 text-emerald-800">
                          Kehadiran
                        </th>
                        <th className="w-32 text-center py-2.5 px-2 bg-blue-50/40 text-blue-800">
                          Pengetahuan
                        </th>
                        <th className="w-32 text-center py-2.5 px-2 bg-indigo-50/40 text-indigo-800">
                          Praktik
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDetailScores.map((row, idx) => {
                        const summary = getScoreSummary(row)
                        return (
                          <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="text-center text-slate-400 font-medium py-2.5 px-2">
                              {idx + 1}
                            </td>
                            <td className="font-bold text-slate-800 py-2.5 px-3">
                              {row.student?.name || '-'}
                            </td>
                            <td className="text-center font-bold text-slate-600 py-2.5 px-2">
                              {(row.student?.class_name || '-').toUpperCase()}
                            </td>

                            {/* Kolom Nilai 1: Rangkuman Kehadiran */}
                            <td className="text-center py-2.5 px-2 bg-emerald-50/15">
                              {summary.attScore !== null ? (
                                <div className="inline-flex flex-col items-center">
                                  <span className="font-black text-emerald-700 text-xs">
                                    {formatSummaryNum(summary.attScore)}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {summary.attPresent}/{summary.attFilled} hadir
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-300 font-semibold">-</span>
                              )}
                            </td>

                            {/* Kolom Nilai 2: Rangkuman Pengetahuan */}
                            <td className="text-center py-2.5 px-2 bg-blue-50/15">
                              {summary.knowAvg !== null ? (
                                <div className="inline-flex flex-col items-center">
                                  <span className="font-black text-blue-700 text-xs">
                                    {formatSummaryNum(summary.knowAvg)}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {summary.knowCount} nilai
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-300 font-semibold">-</span>
                              )}
                            </td>

                            {/* Kolom Nilai 3: Rangkuman Praktik */}
                            <td className="text-center py-2.5 px-2 bg-indigo-50/15">
                              {summary.pracAvg !== null ? (
                                <div className="inline-flex flex-col items-center">
                                  <span className="font-black text-indigo-700 text-xs">
                                    {formatSummaryNum(summary.pracAvg)}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {summary.pracCount} nilai
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-300 font-semibold">-</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-16 text-center text-slate-400">
                  <p className="text-sm font-bold text-slate-600">Tidak ada siswa yang sesuai filter</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {detailScores.length === 0
                      ? `Belum ada siswa terdaftar di ${selectedEkskulDetail.name} pada T.A. ${selectedYear} (Sem. ${selectedSemester}).`
                      : 'Ubah pencarian atau filter kelas/status untuk melihat data lainnya.'}
                  </p>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs shrink-0">
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span>Total: <strong className="text-slate-800">{detailScores.length}</strong></span>
                <span>•</span>
                <span className="text-emerald-700">Dinilai: <strong>{detailScores.filter(s => isScoreFilled(s)).length}</strong></span>
                <span>•</span>
                <span className="text-amber-700">Belum: <strong>{detailScores.filter(s => !isScoreFilled(s)).length}</strong></span>
              </div>
              <button
                onClick={closeEkskulDetail}
                className="btn bg-slate-800 hover:bg-slate-900 text-white py-1.5 px-4 text-xs font-bold rounded-xl"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
