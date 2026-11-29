import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { ErrorState, Loading } from '../components/States';

const LoginPage = lazy(() => import('../pages/LoginPage'));
const AppShell = lazy(() => import('../layouts/AppShell').then(module => ({ default: module.AppShell })));
const DashboardPage = lazy(() => import('../pages/DashboardPage'));
const ResourcePage = lazy(() => import('../pages/ResourcePage'));
const MonitoringAlertPage = lazy(() => import('../pages/MonitoringAlertPage'));
const RiskFormPage = lazy(() => import('../pages/RiskFormPage'));
const HeatMapPage = lazy(() => import('../pages/HeatMapPage'));
const RiskMitigationPage = lazy(() => import('../pages/RiskMitigationPage'));
const DetailPage = lazy(() => import('../pages/DetailPage'));
const GovernanceKPIPage = lazy(() => import('../pages/GovernanceKPIPage'));
const GovernanceDecisionFormPage = lazy(() => import('../pages/GovernanceDecisionFormPage'));
const ComplianceRecordPage = lazy(() => import('../pages/ComplianceRecordPage'));
const AIDecisionPage = lazy(() => import('../pages/AIDecisionPage'));
const AIHistoryPage = lazy(() => import('../pages/AIHistoryPage'));
const AIReviewPage = lazy(() => import('../pages/AIReviewPage'));
const ReportsPage = lazy(() => import('../pages/ReportsPage'));

const configs:Record<string,Parameters<typeof ResourcePage>[0]>={
 '/governance/objectives':{title:'Strategic Objectives',subtitle:'Institutional priorities and performance accountability',endpoint:'/governance/objectives/',columns:[{key:'objective_code',label:'Code'},{key:'title',label:'Objective'},{key:'status',label:'Status',status:true},{key:'priority',label:'Priority',status:true},{key:'progress_percentage',label:'Progress %'},{key:'target_date',label:'Target'}],emptyMessage:'No strategic objectives found.'},
 '/governance/decisions':{title:'Decision Register',subtitle:'Governance decisions, owners, deadlines, and completion',endpoint:'/governance/decisions/',columns:[{key:'decision_number',label:'Decision'},{key:'subject',label:'Subject'},{key:'effective_status',label:'Status',status:true},{key:'deadline',label:'Deadline'}],emptyMessage:'No governance decisions found.'},
 '/risks':{title:'Risk Register',subtitle:'Institutional risks with deterministic 5×5 assessment',endpoint:'/risks/',columns:[{key:'risk_code',label:'Code'},{key:'title',label:'Risk'},{key:'office_name',label:'Office'},{key:'inherent_risk_score',label:'Score'},{key:'inherent_risk_level',label:'Level',status:true},{key:'status',label:'Status',status:true}],emptyMessage:'No risks found for the selected filters.'},
 '/risks/mitigations':{title:'Mitigation Actions',subtitle:'Assigned risk treatments and target dates',endpoint:'/risk-mitigations/',columns:[{key:'action',label:'Action'},{key:'status',label:'Status',status:true},{key:'target_date',label:'Target Date'},{key:'completion_percentage',label:'Completion %'}],emptyMessage:'No mitigation actions found.'},
 '/compliance/corrective-actions':{title:'Corrective Actions',subtitle:'Remediation assignments and target dates',endpoint:'/compliance/corrective-actions/',columns:[{key:'action',label:'Action'},{key:'office_name',label:'Office'},{key:'status',label:'Status',status:true},{key:'target_date',label:'Target Date'}],emptyMessage:'No corrective actions found.'},
 '/compliance/obligations':{title:'Compliance Obligations',subtitle:'Requirements, ownership, evidence, and deadlines',endpoint:'/compliance/obligations/',columns:[{key:'obligation_code',label:'Code'},{key:'title',label:'Obligation'},{key:'office_name',label:'Office'},{key:'risk_level',label:'Risk',status:true},{key:'status',label:'Status',status:true},{key:'due_date',label:'Due'}],emptyMessage:'No compliance obligations found.'},
 '/compliance/findings':{title:'Compliance Findings',subtitle:'Human-validated findings and remediation status',endpoint:'/compliance/findings/',columns:[{key:'finding_number',label:'Finding'},{key:'description',label:'Description'},{key:'severity',label:'Severity',status:true},{key:'status',label:'Status',status:true},{key:'due_date',label:'Due'}],emptyMessage:'No compliance findings found.'},
 '/monitoring/alerts':{title:'Monitoring Alerts',subtitle:'Deterministic exceptions generated from GRACE records',endpoint:'/monitoring/alerts/',columns:[{key:'severity',label:'Severity',status:true},{key:'title',label:'Alert'},{key:'office_name',label:'Office'},{key:'status',label:'Status',status:true},{key:'due_date',label:'Due'}],emptyMessage:'No monitoring alerts found.'},
 '/audit':{title:'Audit Trail',subtitle:'Immutable record of consequential actions',endpoint:'/audit/',columns:[{key:'timestamp',label:'Time'},{key:'user_name',label:'User'},{key:'action',label:'Action'},{key:'entity_type',label:'Entity'},{key:'description',label:'Description'}],emptyMessage:'No audited actions have been recorded.'},
 '/administration/users':{title:'User Administration',subtitle:'Roles, offices, and account state',endpoint:'/users/',columns:[{key:'username',label:'Username'},{key:'full_name',label:'Name'},{key:'email',label:'Email'},{key:'role',label:'Role',status:true},{key:'is_active',label:'Active'}],emptyMessage:'No users found.'},
 '/administration/offices':{title:'Office Administration',subtitle:'Configurable sample organizational units',endpoint:'/offices/',columns:[{key:'code',label:'Code'},{key:'name',label:'Office'},{key:'description',label:'Description'},{key:'is_active',label:'Active'}],emptyMessage:'No offices found.'},
 '/administration/risk-categories':{title:'Risk Categories',subtitle:'Institutional risk classification',endpoint:'/risk-categories/',columns:[{key:'name',label:'Category'},{key:'description',label:'Description'},{key:'is_active',label:'Active'}],emptyMessage:'No risk categories found.'},
 '/administration/settings':{title:'System Settings',subtitle:'GRACE administrative configuration',endpoint:'/settings/',columns:[{key:'key',label:'Key'},{key:'value',label:'Value'},{key:'description',label:'Description'}],emptyMessage:'No system settings configured.'}}
function Protected() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading/>;
  if (!user) return <Navigate to={'/login?next=' + encodeURIComponent(location.pathname + location.search)} replace/>;
  return <AppShell><Suspense fallback={<Loading/>}><Outlet/></Suspense></AppShell>;
}

function Register({ path, config }: { path: string; config: Parameters<typeof ResourcePage>[0] }) {
  const { user } = useAuth();
  if (path.startsWith('/administration/') && user?.role !== 'SYSTEM_ADMIN') {
    return <ErrorState message="Your role cannot access system administration."/>;
  }
  return <ResourcePage key={path} {...config}/>;
}

function AdministrationRedirect({ section }: { section: string }) {
  const { search } = useLocation();
  return <Navigate to={'/administration/' + section + search} replace/>;
}

export default function App() {
  return <Suspense fallback={<Loading/>}><Routes>
    <Route path="/login" element={<LoginPage/>}/>
    <Route element={<Protected/>}>
      <Route path="/dashboard" element={<DashboardPage/>}/>
      {Object.entries(configs).map(([path, config]) => <Route key={path} path={path} element={<Register path={path} config={config}/>}/>)}
      {['users', 'offices', 'risk-categories', 'settings'].map(section => <Route key={section}
        path={'/admin/' + section} element={<AdministrationRedirect section={section}/>}/>)}
      <Route path="/monitoring/alerts/:id" element={<MonitoringAlertPage/>}/>
      <Route path="/risks/new" element={<RiskFormPage/>}/>
      <Route path="/risks/heat-map" element={<HeatMapPage/>}/>
      <Route path="/risks/mitigations/:id" element={<RiskMitigationPage/>}/>
      <Route path="/risks/:id" element={<DetailPage kind="risk"/>}/>
      <Route path="/governance/kpis/:id" element={<GovernanceKPIPage/>}/>
      <Route path="/governance/objectives/:id" element={<DetailPage kind="objective"/>}/>
      <Route path="/governance/decisions/new" element={<GovernanceDecisionFormPage/>}/>
      <Route path="/governance/decisions/:id/edit" element={<GovernanceDecisionFormPage/>}/>
      <Route path="/governance/decisions/:id" element={<DetailPage kind="decision"/>}/>
      <Route path="/compliance/obligations/:id" element={<DetailPage kind="obligation"/>}/>
      <Route path="/compliance/findings/:id" element={<ComplianceRecordPage kind="finding"/>}/>
      <Route path="/compliance/corrective-actions/:id" element={<ComplianceRecordPage kind="corrective-action"/>}/>
      <Route path="/ai/decision-support" element={<AIDecisionPage/>}/>
      <Route path="/ai/history" element={<AIHistoryPage/>}/>
      <Route path="/ai/reviews/:id" element={<AIReviewPage/>}/>
      <Route path="/reports" element={<ReportsPage/>}/>
      <Route path="/reports/:slug" element={<ReportsPage/>}/>
      <Route path="*" element={<Navigate to="/dashboard" replace/>}/>
    </Route>
  </Routes></Suspense>;
}
