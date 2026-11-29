import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Pagination, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { ArrowForward, FileDownloadOutlined, PrintOutlined } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { toTitleCase } from '../utils/text';

type Report = { slug: string; title: string };
type Preview = { columns: string[]; count: number; results: Record<string, string | number | null>[] };
const labels: Record<string, string> = {
  office__name: 'Office', responsible_office__name: 'Responsible Office', risk__risk_code: 'Risk Code', finding__finding_number: 'Finding Number',
};

export default function ReportsPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  if (user?.role !== 'GRC_ADMIN') return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="GRACE Reports"/>
    <Alert severity="info">Report previews and downloads are available to GRC administrators.</Alert>
  </Box>;
  return slug ? <ReportPreview slug={slug} key={slug}/> : <Catalog/>;
}

function Catalog() {
  const reports = useQuery({ queryKey: ['reports'], queryFn: async () => (await api.get<Report[]>('/reports/')).data });
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="GRACE Reports" subtitle="Preview, print, or download governance, risk, and compliance records."/>
    {reports.isPending && <Loading/>}
    {reports.isError && <ErrorState message="The report catalog could not be loaded." onRetry={() => void reports.refetch()}/>}
    <Stack spacing={1.5}>
      {reports.data?.map(report => <Card key={report.slug}><CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }}>
          <Typography component="h2" variant="h6">{toTitleCase(report.title)}</Typography>
          <Button component={Link} to={'/reports/' + report.slug} endIcon={<ArrowForward/>}>Preview Report</Button>
        </Stack>
      </CardContent></Card>)}
    </Stack>
  </Box>;
}

function ReportPreview({ slug }: { slug: string }) {
  const [params, setParams] = useSearchParams();
  const number = Number(params.get('page'));
  const page = Number.isInteger(number) && number > 0 ? number : 1;
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const endpoint = '/reports/' + slug + '/';
  const title = toTitleCase(slug.replaceAll('-', ' '));
  const report = useQuery({ queryKey: ['reports', slug, page],
    queryFn: async () => (await api.get<Preview>(endpoint, { params: { page } })).data,
  });
  async function download() {
    setDownloading(true);
    setDownloadError(false);
    try {
      const { data } = await api.get<Blob>(endpoint, { params: { download: 'csv' }, responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'grace-' + slug + '.csv';
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  }
  const data = report.data;
  const pages = data ? Math.max(1, Math.ceil(data.count / 50)) : 1;
  const status = isAxiosError(report.error) ? report.error.response?.status : undefined;
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={title} action={<Box className="no-print"><BackLink fallback="/reports" label="Back to Reports"/></Box>}/>
    {report.isPending && <Loading/>}
    {report.isError && <ErrorState message={status === 404 ? 'This report could not be found.' : 'The report could not be loaded.'}
      onRetry={status === 404 ? undefined : () => void report.refetch()}/>}
    {data && <>
      <Stack className="no-print" direction="row" gap={1} flexWrap="wrap" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<FileDownloadOutlined/>} onClick={() => void download()} disabled={downloading}>
          {downloading ? 'Downloading…' : 'Download Full CSV'}
        </Button>
        <Button variant="outlined" startIcon={<PrintOutlined/>} onClick={() => window.print()} disabled={!data.results.length}>Print This Page</Button>
      </Stack>
      {downloadError && <Box className="no-print" sx={{ mb: 2 }}><ErrorState message="The CSV could not be downloaded."/></Box>}
      <Card className="report-print">
        <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 1.5 }}>
          {data.count.toLocaleString()} {data.count === 1 ? 'record' : 'records'} · Page {page} of {pages}
        </Typography>
        {data.results.length ? <TableContainer className="report-print" tabIndex={0} aria-label="Scrollable report table">
          <Table size="small" aria-label={title}><TableHead><TableRow>
            {data.columns.map(column => <TableCell scope="col" key={column}>{labels[column] ?? toTitleCase(column)}</TableCell>)}
          </TableRow></TableHead><TableBody>
            {data.results.map((row, index) => <TableRow key={index}>
              {data.columns.map(column => <TableCell key={column} sx={{ overflowWrap: 'anywhere' }}>{row[column] ?? '—'}</TableCell>)}
            </TableRow>)}
          </TableBody></Table>
        </TableContainer> : <EmptyState message={page > pages ? 'Select an available report page.' : 'There are no records in this report.'}/>}
        {(pages > 1 || page > pages) && <Pagination className="no-print" aria-label="Report pages" page={Math.min(page, pages)} count={pages}
          onChange={(_, value) => setParams(value === 1 ? {} : { page: String(value) })} sx={{ p: 2 }}/>}
        {page > pages && <Button className="no-print" onClick={() => setParams({})}>Go to First Page</Button>}
      </Card>
    </>}
  </Box>;
}
