import React, { useState, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import { leadAPI, campaignAPI } from '../services/api';
import { useToast } from '../context/ToastContext';
import { Icons } from '../lib/icons';

interface Job {
  id: string;
  filename: string;
  status: string;
  error?: string | null;
  totalRows: number;
  validLeads: number;
  catchAllLeads: number;
  blockedLeads: number;
  invalidLeads: number;
  duplicates: number;
}

interface ColumnMapping {
  email: string;
  nameMode: 'single' | 'split';
  nameCol: string;
  firstNameCol: string;
  lastNameCol: string;
  companyCol: string;
  positionCol: string;
}

interface IntakePreview {
  sourceName: string;
  columns: string[];
  mapping: ColumnMapping;
  summary: {
    totalRows: number;
    validRows: number;
    importableRows: number;
    invalidRows: number;
    duplicatesInFile: number;
    alreadyInWorkspace: number;
    blocked: number;
    roleAddresses: number;
    noMailServer: number;
    namesCleaned: number;
  };
  rows: Array<{
    email: string;
    name: string;
    company: string | null;
    position: string | null;
    roleAddress: boolean;
    hasMailServer: boolean;
  }>;
  roleAddressSamples: Array<{ email: string; name: string }>;
  mailServers: {
    checked: number;
    withMx: number;
    withoutMx: number;
    domains: Array<{ domain: string; hasMx: boolean }>;
  };
}

interface UploadAreaProps {
  onJobComplete: () => void;
  campaignId?: string;
  allowCampaignSelection?: boolean;
}

const ACCEPTED_EXTENSIONS = ['.csv', '.xlsx', '.xls'];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const UploadArea: React.FC<UploadAreaProps> = ({
  onJobComplete,
  campaignId,
  allowCampaignSelection = false,
}) => {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [uploading, setUploading] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [availableCampaigns, setAvailableCampaigns] = useState<any[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(campaignId || '');

  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [detectedHeaders, setDetectedHeaders] = useState<string[]>([]);
  const [sampleRows, setSampleRows] = useState<Record<string, string>[]>([]);
  const [preview, setPreview] = useState<IntakePreview | null>(null);
  const [previewSource, setPreviewSource] = useState<'file' | 'paste' | null>(null);
  const [importSummary, setImportSummary] = useState<IntakePreview['summary'] | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({
    email: '',
    nameMode: 'single',
    nameCol: '',
    firstNameCol: '',
    lastNameCol: '',
    companyCol: '',
    positionCol: '',
  });

  const fetchJobs = async () => {
    try {
      const res = await leadAPI.getJobs();
      const currentJobs: Job[] = res.data || [];
      setJobs(currentJobs);

      const hasActive = currentJobs.some((j: Job) => ['PENDING', 'PROCESSING', 'VERIFYING'].includes(j.status));
      if (hasActive) {
        pollTimerRef.current = setTimeout(fetchJobs, 3500);
      } else {
        onJobComplete();
      }
    } catch (e) {
      console.error('Failed to poll upload jobs', e);
    }
  };

  useEffect(() => {
    fetchJobs();

    if (allowCampaignSelection && !campaignId) {
      campaignAPI.getAll()
        .then(res => setAvailableCampaigns(res.data || []))
        .catch(() => {});
    }

    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [campaignId, allowCampaignSelection]);

  const analyzeFileHeaders = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');

    if (isExcel) {
      const XLSX = await import('xlsx'); // loaded only when a spreadsheet is chosen
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawData = XLSX.utils.sheet_to_json(firstSheet, { header: 1 }) as any[][];
      if (rawData.length < 1) return toast.error('File appears to be empty', 'Parsing Error');

      const headers = (rawData[0] || []).map((h: any) => String(h || '').trim().replace(/^\uFEFF/, '')).filter(Boolean);
      const samples: Record<string, string>[] = [];
      for (let i = 1; i <= Math.min(3, rawData.length - 1); i++) {
        const row = rawData[i];
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => { obj[h] = row[idx] ? String(row[idx]).trim() : ''; });
        samples.push(obj);
      }
      setupMappingStage(file, headers, samples);
    } else {
      Papa.parse(file, {
        header: true,
        preview: 4,
        skipEmptyLines: true,
        complete: (results) => {
          if (!results.meta.fields || results.meta.fields.length === 0) {
            return toast.error('No headers found in CSV file', 'Parsing Error');
          }
          const headers = results.meta.fields.map(h => h.trim().replace(/^\uFEFF/, '')).filter(Boolean);
          const samples = (results.data as any[]).slice(0, 3);
          setupMappingStage(file, headers, samples);
        },
        error: () => toast.error('Failed to parse CSV preview', 'Error'),
      });
    }
  };

  const setupMappingStage = (file: File, headers: string[], samples: Record<string, string>[]) => {
    setStagedFile(file);
    setPreview(null);
    setImportSummary(null);
    setPreviewSource(null);
    setDetectedHeaders(headers);
    setSampleRows(samples);

    const emailMatch = headers.find(h => /^(work_?email|corporate_?email|email_?address|email|primary_?email)$/i.test(h)) ||
                       headers.find(h => /email/i.test(h)) || '';

    const firstMatch = headers.find(h => /^(first_?name|first|fname)$/i.test(h)) || '';
    const lastMatch = headers.find(h => /^(last_?name|last|lname|surname)$/i.test(h)) || '';
    const fullMatch = headers.find(h => /^(full_?name|contact_?name|lead_?name|name)$/i.test(h) && !/company/i.test(h)) || '';

    const companyMatch = headers.find(h => /^(company_?name|company|organization|account_?name|account)$/i.test(h)) ||
                          headers.find(h => /company|org/i.test(h)) || '';

    const positionMatch = headers.find(h => /^(job_?title|title|position|role|designation)$/i.test(h)) ||
                          headers.find(h => /title|position/i.test(h)) || '';

    setMapping({
      email: emailMatch,
      nameMode: firstMatch && lastMatch ? 'split' : 'single',
      nameCol: fullMatch || headers.find(h => /name/i.test(h)) || '',
      firstNameCol: firstMatch,
      lastNameCol: lastMatch,
      companyCol: companyMatch,
      positionCol: positionMatch,
    });
  };

  const validateAndStageFile = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    const isValidExt = ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!isValidExt) {
      toast.error('Unsupported file format. Please upload a .csv, .xlsx, or .xls file.', 'Invalid File');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast.error('File exceeds the 10MB upload limit.', 'File Too Large');
      return;
    }
    await analyzeFileHeaders(file);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (uploading) return;
    dragDepthRef.current += 1;
    setIsDragActive(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!uploading && !isDragActive) {
      setIsDragActive(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragActive(false);
    if (uploading) return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      await validateAndStageFile(file);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file && !uploading) {
      await validateAndStageFile(file);
    }
  };

  const buildFileForm = (file: File, activeMapping: ColumnMapping) => {
    const form = new FormData();
    form.append('file', file);
    form.append('mapping', JSON.stringify(activeMapping));
    const targetCampaign = campaignId || selectedCampaignId || undefined;
    if (targetCampaign) form.append('campaignId', targetCampaign);
    return form;
  };

  const handlePreviewFile = async () => {
    if (!stagedFile) return;
    if (!mapping.email) {
      return toast.warning('Please select a column for the Email field', 'Validation Error');
    }
    setUploading(true);
    try {
      const res = await leadAPI.previewIntake(buildFileForm(stagedFile, mapping));
      setPreview(res.data as IntakePreview);
      setPreviewSource('file');
      setImportSummary(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not check this list. Review the file and try again.', 'Check Failed');
    } finally {
      setUploading(false);
    }
  };

  const handlePreviewPaste = async () => {
    if (!pasteText.trim()) {
      return toast.warning('Paste your list first — include a first row such as email,name,company.', 'Nothing to Check');
    }
    setUploading(true);
    try {
      const res = await leadAPI.previewIntake({
        csvText: pasteText,
        campaignId: campaignId || selectedCampaignId || undefined,
      });
      setPreview(res.data as IntakePreview);
      setPreviewSource('paste');
      setImportSummary(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not read the pasted list. Check the headings and try again.', 'Check Failed');
    } finally {
      setUploading(false);
    }
  };

  const handleImport = async () => {
    if (!preview) return;
    setUploading(true);
    try {
      let res;
      if (previewSource === 'file' && stagedFile) {
        res = await leadAPI.importIntake(buildFileForm(stagedFile, preview.mapping));
      } else {
        res = await leadAPI.importIntake({
          csvText: pasteText,
          mapping: preview.mapping,
          campaignId: campaignId || selectedCampaignId || undefined,
        });
      }
      setImportSummary(res.data?.summary || preview.summary);
      toast.success(`Imported ${res.data?.imported ?? preview.summary.importableRows} leads`, 'Import Complete');
      setPreview(null);
      setPreviewSource(null);
      setStagedFile(null);
      setPasteText('');
      setDetectedHeaders([]);
      setSampleRows([]);
      await fetchJobs();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Import failed. Nothing was changed — try again.', 'Import Error');
    } finally {
      setUploading(false);
    }
  };

  const resetInput = () => {
    setStagedFile(null);
    setDetectedHeaders([]);
    setSampleRows([]);
    setPreview(null);
    setPreviewSource(null);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">COMPLETED</span>;
      case 'FAILED':
        return <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">FAILED</span>;
      case 'VERIFYING':
        return <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-royal-700 text-gold-300 animate-pulse">VERIFYING</span>;
      case 'PROCESSING':
      case 'PENDING':
      default:
        return <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-royal-700/12 animate-pulse">PROCESSING</span>;
    }
  };

  const summary = preview?.summary || null;

  return (
    <div className="card-midas rounded-2xl p-6 space-y-6">
      <div className="pb-3 border-b border-royal-700/10">
        <h2 className="text-lg font-black text-royal-950 tracking-tight">
          {campaignId ? 'Import Leads Directly to Sequence' : 'Lead Ingestion Studio'}
        </h2>
        <p className="text-xs text-thistle-500 mt-0.5">
          {campaignId
            ? 'Import prospect lists directly into this campaign. Every list is checked before anything is added.'
            : 'Upload or paste a prospect list. We clean names, remove duplicates, flag shared inboxes and check mail servers before you import.'}
        </p>
      </div>

      {importSummary && (
        <div className="p-5 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-2 animate-in fade-in duration-150">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-emerald-900">Import complete</h3>
            <button onClick={() => setImportSummary(null)} className="text-xs font-bold text-emerald-700 hover:text-emerald-900">Dismiss</button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div><span className="block text-[10px] font-bold uppercase text-emerald-700">Imported</span><span className="text-lg font-black text-emerald-900">{importSummary.importableRows}</span></div>
            <div><span className="block text-[10px] font-bold uppercase text-emerald-700">Duplicates skipped</span><span className="text-lg font-black text-emerald-900">{importSummary.duplicatesInFile + importSummary.alreadyInWorkspace}</span></div>
            <div><span className="block text-[10px] font-bold uppercase text-emerald-700">Flagged shared inboxes</span><span className="text-lg font-black text-emerald-900">{importSummary.roleAddresses}</span></div>
            <div><span className="block text-[10px] font-bold uppercase text-emerald-700">No mail server</span><span className="text-lg font-black text-emerald-900">{importSummary.noMailServer}</span></div>
          </div>
        </div>
      )}

      {!stagedFile && !preview && (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload prospect CSV or Excel file"
            onClick={() => !uploading && fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
              isDragActive
                ? 'border-gold-500 bg-thistle-100/80 scale-[0.99]'
                : 'border-royal-700/10 hover:border-gold-500 bg-thistle-50/60 hover:bg-thistle-100/40'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              onChange={handleFileInputChange}
              disabled={uploading}
              className="hidden"
            />
            <div className="w-10 h-10 rounded-2xl bg-white border border-royal-700/10 shadow-xs text-royal-700 mx-auto flex items-center justify-center mb-3">
              <Icons.Upload className="text-gold-600" />
            </div>
            <p className="text-xs font-bold text-royal-950">
              {uploading ? 'Checking list...' : isDragActive ? 'Drop file to analyze headers' : 'Drag & drop prospect CSV/XLSX, or click to browse'}
            </p>
            <p className="text-[11px] text-thistle-500 mt-1">
              Headers are matched for you, then you review a cleanup summary before anything is imported.
            </p>
          </div>

          <div className="p-4 bg-thistle-50/60 border border-royal-700/10 rounded-2xl space-y-2">
            <label htmlFor="paste-leads" className="block text-[10px] font-bold uppercase tracking-wider text-thistle-500">
              Or paste a list (CSV or tab-separated, first row = headings)
            </label>
            <textarea
              id="paste-leads"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              placeholder={'email,name,company\njane@acme.com,  jane   doe ,Acme Corp\ninfo@acme.com,,Acme Corp'}
              className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl text-xs font-mono text-royal-950 focus:outline-none focus:border-gold-500"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handlePreviewPaste}
                disabled={uploading || !pasteText.trim()}
                className="px-4 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50"
              >
                {uploading ? 'Checking list...' : 'Check Pasted List'}
              </button>
            </div>
          </div>
        </>
      )}

      {stagedFile && !preview && (
        <div className="p-5 bg-thistle-50/70 border border-royal-700/12 rounded-2xl space-y-5 animate-in fade-in duration-150">
          <div className="flex items-center justify-between pb-3 border-b border-royal-700/10">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">Step 2: Field Matching</span>
              <h3 className="text-sm font-bold text-royal-950 mt-0.5">Map File Columns to Prospect Fields</h3>
              <p className="text-xs text-thistle-500 font-mono">{stagedFile.name} ({(stagedFile.size / 1024).toFixed(1)} KB)</p>
            </div>
            <button
              onClick={resetInput}
              className="text-xs font-bold text-thistle-500 hover:text-rose-600 transition-colors flex items-center gap-1"
            >
              <Icons.Close />
              <span>Change File</span>
            </button>
          </div>

          {allowCampaignSelection && !campaignId && (
            <div className="p-3 bg-white border border-royal-700/10 rounded-xl space-y-1">
              <label className="block text-[10px] font-bold text-thistle-500 uppercase">
                Assign Upload Directly to a Campaign (Optional)
              </label>
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="w-full px-3 py-1.5 border border-royal-700/10 rounded-lg text-xs font-medium text-royal-950 focus:outline-none focus:border-gold-500"
              >
                <option value="">-- None (Stage as Global Leads) --</option>
                {availableCampaigns.map(c => (
                  <option key={c.id} value={c.id}>{c.name} ({c.status})</option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">
                Email Address <span className="text-rose-500">*</span>
              </label>
              <select
                value={mapping.email}
                onChange={(e) => setMapping({ ...mapping, email: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-bold text-royal-950 focus:outline-none focus:border-gold-500"
              >
                <option value="">-- Select Email Column --</option>
                {detectedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Name Resolution</label>
              <div className="flex bg-thistle-200/70 p-1 rounded-xl mb-1.5">
                <button
                  type="button"
                  onClick={() => setMapping({ ...mapping, nameMode: 'single' })}
                  className={`flex-1 py-1 rounded-lg text-[10px] font-bold transition-all ${
                    mapping.nameMode === 'single' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800'
                  }`}
                >
                  Full Name
                </button>
                <button
                  type="button"
                  onClick={() => setMapping({ ...mapping, nameMode: 'split' })}
                  className={`flex-1 py-1 rounded-lg text-[10px] font-bold transition-all ${
                    mapping.nameMode === 'split' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800'
                  }`}
                >
                  First + Last
                </button>
              </div>

              {mapping.nameMode === 'single' ? (
                <select
                  value={mapping.nameCol}
                  onChange={(e) => setMapping({ ...mapping, nameCol: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl text-royal-950 font-medium focus:outline-none"
                >
                  <option value="">-- Full Name Column --</option>
                  {detectedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={mapping.firstNameCol}
                    onChange={(e) => setMapping({ ...mapping, firstNameCol: e.target.value })}
                    className="w-full px-2 py-2 bg-white border border-royal-700/10 rounded-xl text-[11px] font-medium focus:outline-none"
                  >
                    <option value="">First</option>
                    {detectedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                  <select
                    value={mapping.lastNameCol}
                    onChange={(e) => setMapping({ ...mapping, lastNameCol: e.target.value })}
                    className="w-full px-2 py-2 bg-white border border-royal-700/10 rounded-xl text-[11px] font-medium focus:outline-none"
                  >
                    <option value="">Last</option>
                    {detectedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Company / Account</label>
              <select
                value={mapping.companyCol}
                onChange={(e) => setMapping({ ...mapping, companyCol: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl text-royal-950 font-medium focus:outline-none"
              >
                <option value="">-- Optional Company --</option>
                {detectedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Job Title / Role</label>
              <select
                value={mapping.positionCol}
                onChange={(e) => setMapping({ ...mapping, positionCol: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl text-royal-950 font-medium focus:outline-none"
              >
                <option value="">-- Optional Position --</option>
                {detectedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>
          </div>

          {sampleRows.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-royal-700/10">
              <span className="text-[10px] font-bold uppercase text-thistle-500">Live Sample Data Preview</span>
              <div className="overflow-x-auto bg-white border border-royal-700/10 rounded-xl">
                <table className="min-w-full divide-y divide-royal-700/10 text-left text-[11px]">
                  <thead className="bg-thistle-100/75 font-bold text-royal-800 border-b border-royal-700/10">
                    <tr>
                      <th className="py-2 px-3">Resolved Email</th>
                      <th className="py-2 px-3">Resolved Name</th>
                      <th className="py-2 px-3">Company</th>
                      <th className="py-2 px-3">Position</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-royal-700/10 font-medium text-royal-950">
                    {sampleRows.map((sample, idx) => {
                      const emailVal = mapping.email ? sample[mapping.email] : '—';
                      let nameVal = '—';
                      if (mapping.nameMode === 'split') {
                        const f = mapping.firstNameCol ? sample[mapping.firstNameCol] : '';
                        const l = mapping.lastNameCol ? sample[mapping.lastNameCol] : '';
                        nameVal = `${f} ${l}`.trim() || '—';
                      } else {
                        nameVal = mapping.nameCol ? sample[mapping.nameCol] || '—' : '—';
                      }
                      const compVal = mapping.companyCol ? sample[mapping.companyCol] || '—' : '—';
                      const posVal = mapping.positionCol ? sample[mapping.positionCol] || '—' : '—';

                      return (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-mono font-bold text-royal-950">{emailVal}</td>
                          <td className="py-2 px-3">{nameVal}</td>
                          <td className="py-2 px-3 text-thistle-500">{compVal}</td>
                          <td className="py-2 px-3 text-thistle-500">{posVal}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-royal-700/10 flex flex-col sm:flex-row items-start sm:items-center justify-end gap-3">
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={resetInput}
                className="px-4 py-2 text-xs font-bold text-thistle-500 hover:text-royal-950"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePreviewFile}
                disabled={uploading || !mapping.email}
                className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50"
              >
                {uploading ? 'Checking List...' : 'Review & Clean List'}
              </button>
            </div>
          </div>
        </div>
      )}

      {preview && summary && (
        <div className="p-5 bg-thistle-50/70 border border-royal-700/12 rounded-2xl space-y-5 animate-in fade-in duration-150">
          <div className="flex items-center justify-between pb-3 border-b border-royal-700/10">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">Step 3: Review Before Import</span>
              <h3 className="text-sm font-bold text-royal-950 mt-0.5">{preview.sourceName}</h3>
            </div>
            <button
              onClick={() => { setPreview(null); setPreviewSource(null); }}
              className="text-xs font-bold text-thistle-500 hover:text-rose-600 transition-colors flex items-center gap-1"
            >
              <Icons.Close />
              <span>Back</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-white border border-royal-700/10 rounded-xl">
              <span className="block text-[10px] font-bold uppercase text-thistle-500">Ready to import</span>
              <span className="text-xl font-black text-royal-950">{summary.importableRows}</span>
            </div>
            <div className="p-3 bg-white border border-royal-700/10 rounded-xl">
              <span className="block text-[10px] font-bold uppercase text-thistle-500">Duplicates skipped</span>
              <span className="text-xl font-black text-royal-950">{summary.duplicatesInFile + summary.alreadyInWorkspace}</span>
            </div>
            <div className="p-3 bg-white border border-royal-700/10 rounded-xl">
              <span className="block text-[10px] font-bold uppercase text-thistle-500">Names cleaned</span>
              <span className="text-xl font-black text-royal-950">{summary.namesCleaned}</span>
            </div>
            <div className="p-3 bg-white border border-royal-700/10 rounded-xl">
              <span className="block text-[10px] font-bold uppercase text-thistle-500">Invalid rows</span>
              <span className="text-xl font-black text-royal-950">{summary.invalidRows + summary.blocked}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-thistle-600">
            <p><span className="font-bold text-royal-950">{summary.roleAddresses}</span> shared inbox{summary.roleAddresses === 1 ? '' : 'es'} flagged (kept, but marked for you)</p>
            <p><span className="font-bold text-royal-950">{summary.noMailServer}</span> row{summary.noMailServer === 1 ? '' : 's'} at domains with no mail server</p>
            <p>Mail servers checked: <span className="font-bold text-royal-950">{preview.mailServers.checked}</span> domain{preview.mailServers.checked === 1 ? '' : 's'}</p>
          </div>

          {preview.roleAddressSamples.length > 0 && (
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-[11px] text-amber-900">
              <span className="font-bold">Shared inbox examples:</span>{' '}
              {preview.roleAddressSamples.map(r => r.email).join(', ')}
            </div>
          )}

          {preview.mailServers.withoutMx > 0 && (
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-[11px] text-amber-900">
              <span className="font-bold">No mail server found for:</span>{' '}
              {preview.mailServers.domains.filter(d => !d.hasMx).map(d => d.domain).join(', ')}
            </div>
          )}

          {preview.rows.length > 0 && (
            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase text-thistle-500">Preview (first {preview.rows.length} of {summary.importableRows})</span>
              <div className="overflow-x-auto bg-white border border-royal-700/10 rounded-xl max-h-72 overflow-y-auto">
                <table className="min-w-full divide-y divide-royal-700/10 text-left text-[11px]">
                  <thead className="bg-thistle-100/75 font-bold text-royal-800 border-b border-royal-700/10 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Email</th>
                      <th className="py-2 px-3">Name</th>
                      <th className="py-2 px-3">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-royal-700/10 font-medium text-royal-950">
                    {preview.rows.map((row) => (
                      <tr key={row.email}>
                        <td className="py-2 px-3 font-mono">{row.email}</td>
                        <td className="py-2 px-3">{row.name || '—'}</td>
                        <td className="py-2 px-3 space-x-1">
                          {row.roleAddress && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Shared inbox</span>}
                          {!row.hasMailServer && <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">No mail server</span>}
                          {!row.roleAddress && row.hasMailServer && <span className="text-thistle-400">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-royal-700/10 flex flex-col sm:flex-row items-start sm:items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => { setPreview(null); setPreviewSource(null); }}
              className="px-4 py-2 text-xs font-bold text-thistle-500 hover:text-royal-950"
            >
              Back
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={uploading || summary.importableRows === 0}
              className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50"
            >
              {uploading ? 'Importing...' : `Import ${summary.importableRows} Lead${summary.importableRows === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      )}

      {jobs.length > 0 && (
        <div className="space-y-3 pt-4 border-t border-royal-700/10">
          <h3 className="text-xs font-bold text-thistle-500 uppercase tracking-wider">Recent Ingestion Batches</h3>
          <div className="space-y-2">
            {jobs.map((job) => (
              <div key={job.id} className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-xl flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold text-royal-950 font-mono">{job.filename}</p>
                  <p className="text-[11px] text-thistle-500 mt-0.5">
                    Valid: <span className="font-bold text-royal-950">{job.validLeads}</span> ·
                    Catch-All: <span className="font-bold text-royal-950">{job.catchAllLeads}</span> ·
                    Invalid: <span className="font-bold text-royal-950">{job.invalidLeads}</span> ·
                    Suppressed: <span className="font-bold text-royal-950">{job.blockedLeads}</span> ·
                    Duplicates: <span className="font-bold text-royal-950">{job.duplicates}</span>
                  </p>
                  {job.status === 'FAILED' && job.error && (
                    <p className="text-[11px] text-rose-700 font-semibold mt-1">{job.error}</p>
                  )}
                </div>
                <div>{getStatusBadge(job.status)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
