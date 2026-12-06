import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth";
import {
  buildJournalEntryForDocument,
  DEFAULT_CHILEAN_ACCOUNTS,
} from "../src/lib/accounting";
import { SHORTCUT_TEMPLATES } from "../src/lib/automation-shortcuts";

const prisma = new PrismaClient();

async function main() {
  // Limpieza en orden de dependencias
  await prisma.paykuPayment.deleteMany();
  await prisma.automationRule.deleteMany();
  await prisma.journalLine.deleteMany();
  await prisma.journalEntry.deleteMany();
  await prisma.accountingAccount.deleteMany();
  await prisma.backgroundJob.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.reconciliationMatch.deleteMany();
  await prisma.agentTrace.deleteMany();
  await prisma.documentCapture.deleteMany();
  await prisma.document.deleteMany();
  await prisma.bankTransaction.deleteMany();
  await prisma.reconciliationPeriod.deleteMany();
  await prisma.bankAccount.deleteMany();
  await prisma.agentMemoryRule.deleteMany();
  await prisma.fund.deleteMany();
  await prisma.costCenter.deleteMany();
  await prisma.counterparty.deleteMany();
  await prisma.whatsAppSession.deleteMany();
  await prisma.companySettings.deleteMany();
  await prisma.user.deleteMany();
  await prisma.organization.deleteMany();

  // =========================================================================
  // HISTORIA END-TO-END: CONSTRUCTORA ANDES SpA · SEMANA DEL 1 AL 6 DIC 2026
  // -------------------------------------------------------------------------
  // Esta empresa mediana de ingeniería y mantención operaba entre portales
  // bancarios, WhatsApp, correos y planillas Excel. Con Kairo centralizó:
  //  1. Escudo de pagos (Factoring Ley 19.983, duplicados, umbral OC, riesgo)
  //  2. Proveedores con antecedentes oficiales (SII/CMF/PJUD + malla socios)
  //  3. Fondos por rendir desde terreno (WhatsApp + Portal móvil sin planilla)
  //  4. Conciliación bancaria en 4 niveles con reglas aprendidas y cruce 1:N
  //  5. Netting (cruce de saldos) + Cobranza inteligente con Payku
  //  6. Contabilidad automática cuadrada lista para Nubox/Softland/Defontana
  // =========================================================================

  // 0. Organización y Políticas de Empresa
  const org = await prisma.organization.create({
    data: {
      name: "Constructora Andes SpA",
      rut: "76.842.190-0",
      slug: "constructora-andes",
    },
  });

  // Saldo inicial = suma exacta de los saldos iniciales de ambas cuentas bancarias
  // Cuenta Principal ($19.450.000) + Cuenta Obras ($5.800.000) = $25.250.000
  const OPENING_PRINCIPAL = 19_450_000;
  const OPENING_OBRAS = 5_800_000;

  await prisma.companySettings.create({
    data: {
      organizationId: org.id,
      legalName: "Constructora Andes SpA",
      rut: "76.842.190-0",
      activeUserName: "Luis Francisco Barra",
      defaultPayrollBank: "banco_estado",
      payerAccountNumber: "00-76842190-01",
      payrollDelimiter: ";",
      payrollRutFormat: "clean",
      initialCashBalance: OPENING_PRINCIPAL + OPENING_OBRAS,
      ocThresholdClp: 2_500_000,
      foodPolicyLimitClp: 35_000,
      enforceSegregation: true,
    },
  });

  // 1. Equipo con segregación de funciones
  const teamPasswordHash = hashPassword("kairo123");
  const [adminUser, approverUser, treasurerUser, submitterUser] = await Promise.all([
    prisma.user.create({
      data: {
        email: "admin@constructoraandes.cl",
        passwordHash: teamPasswordHash,
        name: "Luis Francisco Barra",
        rut: "16.482.190-0",
        role: "ADMIN",
        organizationId: org.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "gerencia@constructoraandes.cl",
        passwordHash: teamPasswordHash,
        name: "Carolina Soto (Gerencia)",
        rut: "14.210.345-1",
        role: "APPROVER",
        organizationId: org.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "tesoreria@constructoraandes.cl",
        passwordHash: teamPasswordHash,
        name: "Matías Silva (Tesorería)",
        rut: "17.904.112-K",
        role: "TREASURER",
        organizationId: org.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "terreno@constructoraandes.cl",
        passwordHash: teamPasswordHash,
        name: "Carlos Méndez (Obra Norte)",
        rut: "18.332.510-8",
        role: "SUBMITTER",
        organizationId: org.id,
      },
    }),
  ]);

  // 2. Plan de Cuentas Chileno y Centros de Costo
  const accounts = await Promise.all(
    DEFAULT_CHILEAN_ACCOUNTS.map((a) =>
      prisma.accountingAccount.create({
        data: {
          organizationId: org.id,
          code: a.code,
          name: a.name,
          type: a.type,
          categoryMap: a.categoryMap ?? null,
          isSystem: Boolean(a.isSystem),
        },
      })
    )
  );

  const [ccObraNorte, ccMantSur, ccValpo, ccAdmin] = await Promise.all([
    prisma.costCenter.create({
      data: { organizationId: org.id, code: "CC-OBRA-N", name: "Obra Norte (Edificio Cordillera)" },
    }),
    prisma.costCenter.create({
      data: { organizationId: org.id, code: "CC-MANT-S", name: "Mantención Sur (Contratos Retail)" },
    }),
    prisma.costCenter.create({
      data: { organizationId: org.id, code: "CC-VALPO", name: "Obra Valparaíso (Entregada)" },
    }),
    prisma.costCenter.create({
      data: { organizationId: org.id, code: "CC-ADMIN", name: "Administración Central" },
    }),
  ]);

  const checkedDate = new Date("2026-12-05T14:00:00Z");

  // 3. Directorio de Proveedores y Clientes (todos con RUT Módulo 11 válido)
  const sodimac = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "96.792.430-K",
      name: "Sodimac S.A.",
      contactEmail: "pagos@sodimac.cl",
      contactPhone: "+56988120001",
      isSupplier: true,
      isCustomer: true,
      bankAccountInfo: JSON.stringify({
        bank: "Banco de Chile",
        accountType: "Cuenta Corriente",
        accountNumber: "00-96792430-01",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "96.792.430-K",
        resolvedName: "Sodimac S.A.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 10,
        entityTier: "REGULATED_LARGE",
        riskFactors: [
          {
            label: "Gran empresa consolidada (SII)",
            impact: "POSITIVE",
            detail: "Ha vendido $78,8 mil millones al Estado en 148.125 órdenes de compra entre 2013 y 2026.",
          },
          {
            label: "Sin sanciones regulatorias CMF",
            impact: "POSITIVE",
            detail: "No registra multas ni sanciones vigentes ante la Comisión para el Mercado Financiero.",
          },
          {
            label: "Litigiosidad acorde a escala nacional",
            impact: "NEUTRAL",
            detail: "62 causas civiles y 14 laborales históricas, proporcionales a su operación nacional.",
          },
        ],
        riskSummary:
          "Riesgo bajo (10/100): Gran Empresa SII perteneciente al Grupo Falabella. Sin sanciones CMF ni cobranza laboral activa. Además opera como cliente de mantención (habilita cruce de saldos).",
        siiProfile: {
          constitutionDate: "Sociedad Anónima vigente",
          sizeClassification: "Gran empresa",
          capital: "Grupo Falabella",
          commune: "Renca, Metropolitana de Santiago",
          activities: [
            "475201 — Venta al por menor de artículos de ferretería y materiales de construcción",
          ],
          stateSalesSummary:
            "Ha vendido $78,8 mil millones al Estado en 148.125 órdenes de compra (2013–2026).",
          partnersSummary:
            "2 sociedades socias: Inversiones y Prestaciones Venser Seis Ltda., Inversiones Parmin SpA",
          primaryProfileUrl: "https://verificadatos.cl/empresa/sodimac-sa-96792430-k",
          sources: [
            {
              title: "Sodimac S.A. · RUT 96.792.430-K",
              url: "https://verificadatos.cl/empresa/sodimac-sa-96792430-k",
            },
          ],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 62, laborTotal: 14, laborCollectionTotal: 0, ttaTotal: 2, samples: [] },
        legalCitations: [],
      }),
      // Malla societaria se consulta en vivo vía Croma API (no precargada con datos ficticios)
    },
  });

  const hcp = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "76.539.813-4",
      name: "Health Consulting Partners SpA",
      contactEmail: "facturacion@hcp.cl",
      contactPhone: "+56994102233",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "Banco Santander",
        accountType: "Cuenta Corriente",
        accountNumber: "00-76539813-40",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "76.539.813-4",
        resolvedName: "Health Consulting Partners SpA",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 5,
        entityTier: "REGULATED_LARGE",
        riskFactors: [
          {
            label: "Trayectoria comprobada (+11 años)",
            impact: "POSITIVE",
            detail: "Constituida en septiembre de 2015 con capital de $82.542.669 y 65 trabajadores.",
          },
          {
            label: "Historial limpio en tribunales y CMF",
            impact: "POSITIVE",
            detail: "0 sanciones CMF, 0 causas civiles, 0 causas laborales y 0 causas tributarias.",
          },
          {
            label: "Proveedor habitual del Estado",
            impact: "POSITIVE",
            detail: "$2.700 millones facturados en 687 órdenes de compra públicas (2017–2026).",
          },
        ],
        riskSummary:
          "Riesgo bajo (5/100): Gran Empresa SII con más de 11 años de operación, capital $82,5M y sin sanciones ni causas judiciales. Aprobada para pago automático.",
        siiProfile: {
          constitutionDate: "01/09/2015",
          startActivitiesDate: "14/09/2015",
          sizeClassification: "Gran empresa",
          capital: "$82.542.669",
          commune: "Providencia, Metropolitana de Santiago",
          activities: [
            "620200 — Actividades de consultoría de informática",
            "661903 — Asesoría y consultoría en inversión financiera",
          ],
          stateSalesSummary:
            "Ha vendido $2,7 mil millones al Estado en 687 órdenes de compra (2017–2026).",
          partnersSummary: "18 socios conocidos: 4 empresas · 14 personas",
          primaryProfileUrl:
            "https://verificadatos.cl/empresa/health-consulting-partners-spa-76539813-4",
          sources: [
            {
              title: "Health Consulting Partners SpA · RUT 76.539.813-4",
              url: "https://verificadatos.cl/empresa/health-consulting-partners-spa-76539813-4",
            },
          ],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 0, laborTotal: 0, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
      corporateGraphJson: JSON.stringify({
        rootRut: "76.539.813-4",
        rootName: "Health Consulting Partners SpA",
        generatedAt: checkedDate.toISOString(),
        nodes: [
          {
            id: "root-hcp",
            name: "Health Consulting Partners SpA",
            rut: "76.539.813-4",
            type: "target",
            depth: 0,
            riskLevel: "LOW",
          },
          {
            id: "hcp-p1",
            name: "Inversiones HCP Chile SpA",
            rut: "76.490.210-3",
            type: "partner_company",
            depth: 1,
            siiSummary: "Sociedad matriz · Providencia · vigente",
            riskLevel: "LOW",
          },
          {
            id: "hcp-p2",
            name: "Asesorías Digitales Andinas Ltda.",
            rut: "76.310.450-8",
            type: "partner_company",
            depth: 1,
            siiSummary: "Consultoría tecnológica · sin alertas",
            riskLevel: "LOW",
          },
          {
            id: "hcp-p3",
            name: "Andrés Larraín Covarrubias",
            rut: null,
            type: "partner_person",
            depth: 1,
            siiSummary: "Socio fundador · Director",
          },
        ],
        edges: [
          { from: "root-hcp", to: "hcp-p1", relation: "SOCIO" },
          { from: "root-hcp", to: "hcp-p2", relation: "SOCIO" },
          { from: "root-hcp", to: "hcp-p3", relation: "SOCIO" },
        ],
      }),
    },
  });

  const hormigones = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "76.418.250-2",
      name: "Hormigones del Sur SpA",
      contactEmail: "cobranza@hormigonesdelsur.cl",
      contactPhone: "+56982341190",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "Banco de Chile",
        accountType: "Cuenta Corriente",
        accountNumber: "00-76418250-02",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "76.418.250-2",
        resolvedName: "Hormigones del Sur SpA",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 14,
        entityTier: "ESTABLISHED",
        riskFactors: [
          {
            label: "Empresa consolidada (9 años)",
            impact: "POSITIVE",
            detail: "Inicio de actividades en marzo de 2017 con capital pagado de $145.000.000.",
          },
          {
            label: "Sin cobranza laboral ni sanciones CMF",
            impact: "POSITIVE",
            detail: "Cumplimiento previsional al día y sin sanciones administrativas.",
          },
        ],
        riskSummary:
          "Riesgo bajo (14/100): proveedor estructural consolidado de hormigón premezclado. Sin sanciones CMF ni demandas laborales.",
        siiProfile: {
          constitutionDate: "15/03/2017",
          startActivitiesDate: "22/03/2017",
          sizeClassification: "Mediana empresa",
          capital: "$145.000.000",
          commune: "San Bernardo, Metropolitana de Santiago",
          activities: [
            "239500 — Fabricación de artículos de hormigón, cemento y yeso",
            "466302 — Venta al por mayor de materiales de construcción",
          ],
          stateSalesSummary: "Proveedor habitual de obras civiles en Región Metropolitana y VI Región.",
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 2, laborTotal: 1, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const abas = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "78.078.262-5",
      name: "Abastecimiento Ágil SpA",
      contactEmail: "ventas@abastecimientoagil.cl",
      contactPhone: "+56971123456",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "BancoEstado",
        accountType: "Cuenta Emprendedor",
        accountNumber: "00-78078262-51",
      }),
      cromaRiskLevel: "MEDIUM",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "78.078.262-5",
        resolvedName: "Abastecimiento Ágil SpA",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "MEDIUM",
        riskScore: 42,
        entityTier: "NEW_OR_MICRO",
        riskFactors: [
          {
            label: "Empresa de creación reciente",
            impact: "WARNING",
            detail: "Constituida el 24/12/2024; menos de 2 años de historial tributario.",
          },
          {
            label: "Capital inicial acotado y socios no publicados",
            impact: "WARNING",
            detail: "Capital declarado de $500.000 sin nómina pública de socios en Diario Oficial.",
          },
          {
            label: "Sin sanciones ni causas judiciales",
            impact: "POSITIVE",
            detail: "No presenta multas CMF ni demandas laborales o civiles.",
          },
        ],
        riskSummary:
          "Riesgo medio (42/100): empresa constituida recientemente (24/12/2024, capital $500.000, sin socios publicados). Se recomienda verificar recepción conforme antes de liberar montos altos.",
        siiProfile: {
          constitutionDate: "24/12/2024",
          startActivitiesDate: "28/12/2024",
          sizeClassification: "Microempresa / Reciente",
          capital: "$500.000",
          commune: "Los Ángeles, Biobío",
          activities: [
            "479100 — Venta al por menor por correo, internet y vía telefónica",
          ],
          stateSalesSummary:
            "Ha vendido $2,7 millones al Estado en 19 órdenes de compra en 2025.",
          partnersSummary: "Sin socios publicados en Diario Oficial",
          primaryProfileUrl:
            "https://verificadatos.cl/empresa/abastecimiento-agil-spa-78078262-5",
          sources: [
            {
              title: "Abastecimiento Ágil SpA · RUT 78.078.262-5",
              url: "https://verificadatos.cl/empresa/abastecimiento-agil-spa-78078262-5",
            },
          ],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 0, laborTotal: 0, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const pacifico = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "77.450.120-7",
      name: "Arriendos Industriales Pacífico Ltda.",
      contactEmail: "finanzas@arriendospacifico.cl",
      contactPhone: "+56963218800",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "BCI",
        accountType: "Cuenta Corriente",
        accountNumber: "00-77450120-22",
      }),
      cromaRiskLevel: "HIGH",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "77.450.120-7",
        resolvedName: "Arriendos Industriales Pacífico Ltda.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "HIGH",
        riskScore: 78,
        entityTier: "PYME",
        riskFactors: [
          {
            label: "3 causas de cobranza laboral y previsional",
            impact: "CRITICAL",
            detail: "Registra demandas vigentes por cotizaciones previsionales impagas en Santiago (riesgo de responsabilidad solidaria en obra).",
          },
          {
            label: "Sociedad vinculada con alertas similares",
            impact: "WARNING",
            detail: "Su sociedad controladora participa en otra empresa del mismo giro creada en 2024.",
          },
        ],
        riskSummary:
          "Riesgo alto (78/100 · caso demo): presenta 3 causas de cobranza laboral/previsional en tribunales. Revisa antecedentes antes de aprobar nuevos pagos.",
        siiProfile: {
          constitutionDate: "10/08/2021",
          startActivitiesDate: "18/08/2021",
          sizeClassification: "Pequeña empresa",
          capital: "$5.000.000",
          commune: "Quilicura, Metropolitana de Santiago",
          activities: ["773001 — Alquiler de maquinaria y equipo de construcción"],
          partnersSummary: "2 socios: Inversiones Pacífico Sur SpA (60%) y Rodrigo Valenzuela Soto (40%)",
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: {
          civilTotal: 4,
          laborTotal: 2,
          laborCollectionTotal: 3,
          ttaTotal: 0,
          samples: [
            {
              caseNumber: "RIT P-1842-2026",
              court: "Juzgado de Cobranza Laboral y Previsional de Santiago",
              caseTitle: "AFP Habitat S.A. c/ Arriendos Industriales Pacífico Ltda.",
              rulingDate: "14/10/2026",
            },
            {
              caseNumber: "RIT P-0914-2026",
              court: "Juzgado de Cobranza Laboral y Previsional de Santiago",
              caseTitle: "AFC Chile II S.A. c/ Arriendos Industriales Pacífico Ltda.",
              rulingDate: "02/08/2026",
            },
            {
              caseNumber: "RIT C-4120-2025",
              court: "14° Juzgado Civil de Santiago",
              caseTitle: "Leasing Andino S.A. c/ Arriendos Industriales Pacífico Ltda.",
              rulingDate: "19/11/2025",
            },
          ],
        },
        legalCitations: [],
      }),
      corporateGraphJson: JSON.stringify({
        rootRut: "77.450.120-7",
        rootName: "Arriendos Industriales Pacífico Ltda.",
        generatedAt: checkedDate.toISOString(),
        nodes: [
          {
            id: "root-pacifico",
            name: "Arriendos Industriales Pacífico Ltda.",
            rut: "77.450.120-7",
            type: "target",
            depth: 0,
            riskLevel: "HIGH",
          },
          {
            id: "pac-p1",
            name: "Inversiones Pacífico Sur SpA",
            rut: "77.210.840-5",
            type: "partner_company",
            depth: 1,
            siiSummary: "Participación 60% · 2 causas de cobranza laboral",
            riskLevel: "HIGH",
          },
          {
            id: "pac-p2",
            name: "Rodrigo Valenzuela Soto",
            rut: null,
            type: "partner_person",
            depth: 1,
            siiSummary: "Socio administrador · 40%",
          },
          {
            id: "pac-l2-1",
            name: "Transportes y Maquinarias Pacífico SpA",
            rut: "78.012.440-9",
            type: "related_company",
            depth: 2,
            siiSummary: "Mismo giro arriendo de equipos · constituida en 2024",
            riskLevel: "MEDIUM",
          },
        ],
        edges: [
          { from: "root-pacifico", to: "pac-p1", relation: "SOCIO" },
          { from: "root-pacifico", to: "pac-p2", relation: "SOCIO" },
          { from: "pac-p1", to: "pac-l2-1", relation: "RELACIONADA" },
        ],
      }),
    },
  });

  const itau = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "97.023.000-9",
      name: "Banco Itaú Chile",
      contactEmail: "empresas@itau.cl",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "Banco Itaú",
        accountType: "Cuenta Corriente",
        accountNumber: "00-97023000-09",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "97.023.000-9",
        resolvedName: "BANCO ITAÚ CHILE",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 18,
        entityTier: "REGULATED_LARGE",
        riskFactors: [
          {
            label: "Entidad bancaria regulada por la CMF",
            impact: "POSITIVE",
            detail: "33 años de trayectoria continua como institución financiera en Chile.",
          },
          {
            label: "Ponderación contextual de litigios",
            impact: "NEUTRAL",
            detail: "Las causas civiles/laborales y resoluciones CMF son esperables por volumen bancario y no representan riesgo de contraparte.",
          },
        ],
        riskSummary:
          "Riesgo bajo (18/100): entidad financiera regulada con 33 años de trayectoria. Las resoluciones CMF y causas judiciales son proporcionales a su escala bancaria.",
        siiProfile: {
          constitutionDate: "01/01/1993",
          startActivitiesDate: "01/01/1993",
          sizeClassification: "Gran empresa · Gran Contribuyente",
          capital: "Banco regulado CMF",
          commune: "Las Condes, Metropolitana de Santiago",
          activities: ["641910 — Actividades bancarias (principal)"],
          primaryProfileUrl: "https://datario.cl/rut/97023000-9",
          sources: [{ title: "BANCO ITAÚ CHILE — Datario", url: "https://datario.cl/rut/97023000-9" }],
        },
        cmfSanctions: { total: 6, items: [] },
        pjud: { civilTotal: 551, laborTotal: 99, laborCollectionTotal: 6, ttaTotal: 15, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const entel = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "96.806.980-2",
      name: "Entel PCS Telecomunicaciones S.A.",
      contactEmail: "empresas@entel.cl",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "Banco de Chile",
        accountType: "Cuenta Corriente",
        accountNumber: "00-96806980-02",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "96.806.980-2",
        resolvedName: "Entel PCS Telecomunicaciones S.A.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 8,
        entityTier: "REGULATED_LARGE",
        riskFactors: [
          {
            label: "Gran empresa regulada (desde 1996)",
            impact: "POSITIVE",
            detail: "Sociedad Anónima abierta con $26,7 mil millones en 10.052 OC al Estado.",
          },
          {
            label: "Sin sanciones CMF ni cobranza laboral",
            impact: "POSITIVE",
            detail: "Cumplimiento regulatorio y laboral sin alertas.",
          },
        ],
        riskSummary:
          "Riesgo bajo (8/100): Gran Empresa SII de telecomunicaciones (inicio 1996). Sin sanciones CMF ni cobranza laboral.",
        siiProfile: {
          constitutionDate: "29/10/1996",
          startActivitiesDate: "29/10/1996",
          sizeClassification: "Gran empresa",
          capital: "Sociedad Anónima abierta",
          commune: "Las Condes, Metropolitana de Santiago",
          activities: ["612010 — Telefonía móvil y telecomunicaciones"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 7, laborTotal: 3, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const copec = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "99.520.000-7",
      name: "Copec S.A.",
      contactEmail: "flota@copec.cl",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "Banco Santander",
        accountType: "Cuenta Corriente",
        accountNumber: "00-99520000-07",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "99.520.000-7",
        resolvedName: "Copec S.A.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 6,
        entityTier: "REGULATED_LARGE",
        riskFactors: [
          {
            label: "Gran contribuyente SII",
            impact: "POSITIVE",
            detail: "Compañía de Petróleos de Chile con cobertura nacional y trayectoria desde 1934.",
          },
        ],
        riskSummary:
          "Riesgo bajo (6/100): Gran Empresa de energía y combustibles. Sin sanciones CMF vigentes.",
        siiProfile: {
          constitutionDate: "31/10/1934",
          sizeClassification: "Gran empresa",
          capital: "Sociedad Anónima abierta",
          commune: "Las Condes, Metropolitana de Santiago",
          activities: ["473000 — Venta al por menor de combustible para vehículos automotores"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 19, laborTotal: 5, laborCollectionTotal: 0, ttaTotal: 1, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const autopistaCentral = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "96.929.960-7",
      name: "Autopista Central S.A.",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "Banco de Chile",
        accountType: "Cuenta Corriente",
        accountNumber: "00-96929960-07",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "96.929.960-7",
        resolvedName: "Autopista Central S.A.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 9,
        entityTier: "REGULATED_LARGE",
        riskFactors: [
          {
            label: "Concesionaria vial regulada",
            impact: "POSITIVE",
            detail: "Operadora de autopista urbana concesionada con giro activo desde 2000.",
          },
        ],
        riskSummary: "Riesgo bajo (9/100): concesionaria vial de infraestructura pública sin sanciones CMF.",
        siiProfile: {
          constitutionDate: "12/06/2000",
          sizeClassification: "Gran empresa",
          capital: "Sociedad Concesionaria",
          commune: "Santiago, Metropolitana de Santiago",
          activities: ["522190 — Explotación de concesiones viales y peajes"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 12, laborTotal: 2, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const parrillaCordillera = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "76.903.410-2",
      name: "Restaurante Parrilla Cordillera Ltda.",
      isSupplier: true,
      isCustomer: false,
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "76.903.410-2",
        resolvedName: "Restaurante Parrilla Cordillera Ltda.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 16,
        entityTier: "PYME",
        riskFactors: [
          {
            label: "Comercio establecido en terreno",
            impact: "POSITIVE",
            detail: "Giro gastronómico activo desde 2019 en Huechuraba, sin demandas laborales.",
          },
        ],
        riskSummary: "Riesgo bajo (16/100): comercio local de alimentación sin alertas tributarias ni judiciales.",
        siiProfile: {
          constitutionDate: "05/04/2019",
          sizeClassification: "Pequeña empresa",
          capital: "$12.000.000",
          commune: "Huechuraba, Metropolitana de Santiago",
          activities: ["561000 — Actividades de restaurantes y servicio móvil de comidas"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 0, laborTotal: 0, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const ferreteriaSur = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "76.315.840-3",
      name: "Ferretería Eléctrica Sur Ltda.",
      contactEmail: "ventas@ferreteriaelectricasur.cl",
      isSupplier: true,
      isCustomer: false,
      bankAccountInfo: JSON.stringify({
        bank: "BancoEstado",
        accountType: "Cuenta Corriente",
        accountNumber: "00-76315840-03",
      }),
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "76.315.840-3",
        resolvedName: "Ferretería Eléctrica Sur Ltda.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 15,
        entityTier: "ESTABLISHED",
        riskFactors: [
          {
            label: "Proveedor regional con 10 años de operación",
            impact: "POSITIVE",
            detail: "Insumos eléctricos certificados SEC, sin cobranza laboral ni sanciones.",
          },
        ],
        riskSummary: "Riesgo bajo (15/100): distribuidora eléctrica consolidada, sin alertas judiciales.",
        siiProfile: {
          constitutionDate: "19/05/2016",
          sizeClassification: "Mediana empresa",
          capital: "$48.000.000",
          commune: "Concepción, Biobío",
          activities: ["465909 — Venta al por mayor de materiales eléctricos e iluminación"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 1, laborTotal: 0, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  // Clientes B2B (Cuentas por Cobrar)
  const inmobiliariaSur = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "76.198.420-9",
      name: "Inmobiliaria Costanera Sur S.A.",
      contactEmail: "tesoreria@costanerasur.cl",
      contactPhone: "+56991234567",
      isSupplier: false,
      isCustomer: true,
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "76.198.420-9",
        resolvedName: "Inmobiliaria Costanera Sur S.A.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 12,
        entityTier: "ESTABLISHED",
        riskFactors: [
          {
            label: "Cliente inmobiliario consolidado",
            impact: "POSITIVE",
            detail: "12 años de trayectoria en proyectos habitacionales y oficinas en RM.",
          },
        ],
        riskSummary: "Riesgo bajo (12/100): cliente B2B solvente con historial de pago regular.",
        siiProfile: {
          constitutionDate: "14/02/2014",
          sizeClassification: "Gran empresa",
          capital: "$890.000.000",
          commune: "Vitacura, Metropolitana de Santiago",
          activities: ["681012 — Desarrollo de proyectos inmobiliarios"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 3, laborTotal: 0, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const logisticaCentral = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "77.112.890-4",
      name: "Logística Industrial Central SpA",
      contactEmail: "cxp@logisticacentral.cl",
      contactPhone: "+56977654321",
      isSupplier: false,
      isCustomer: true,
      cromaRiskLevel: "MEDIUM",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "77.112.890-4",
        resolvedName: "Logística Industrial Central SpA",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "MEDIUM",
        riskScore: 44,
        entityTier: "PYME",
        riskFactors: [
          {
            label: "Morosidad comercial observada (42 días)",
            impact: "WARNING",
            detail: "Factura #271 supera 30 días de atraso; recomendable cobrar con link de pago directo.",
          },
          {
            label: "2 causas civiles en trámite",
            impact: "WARNING",
            detail: "Registra litigios civiles menores durante 2025–2026.",
          },
        ],
        riskSummary: "Riesgo medio (44/100): cliente con demoras recurrentes en pago; priorizar cobranza activa.",
        siiProfile: {
          constitutionDate: "03/11/2020",
          sizeClassification: "Mediana empresa",
          capital: "$35.000.000",
          commune: "Pudahuel, Metropolitana de Santiago",
          activities: ["521009 — Almacenamiento y depósito industrial"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 2, laborTotal: 1, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  const pacificoNorte = await prisma.counterparty.create({
    data: {
      organizationId: org.id,
      rut: "76.624.110-7",
      name: "Constructora Pacífico Norte S.A.",
      contactEmail: "pagos@pacificonorte.cl",
      contactPhone: "+56995501122",
      isSupplier: false,
      isCustomer: true,
      cromaRiskLevel: "LOW",
      cromaCheckedAt: checkedDate,
      cromaReportJson: JSON.stringify({
        rut: "76.624.110-7",
        resolvedName: "Constructora Pacífico Norte S.A.",
        checkedAt: checkedDate.toISOString(),
        riskLevel: "LOW",
        riskScore: 11,
        entityTier: "ESTABLISHED",
        riskFactors: [
          {
            label: "Cliente puntual (pago online confirmado)",
            impact: "POSITIVE",
            detail: "Liquidó Factura #289 ($2.150.000) vía Payku sin atrasos.",
          },
        ],
        riskSummary: "Riesgo bajo (11/100): cliente corporativo de obras industriales con excelente comportamiento de pago.",
        siiProfile: {
          constitutionDate: "20/07/2016",
          sizeClassification: "Gran empresa",
          capital: "$420.000.000",
          commune: "Las Condes, Metropolitana de Santiago",
          activities: ["410020 — Construcción de edificios no residenciales"],
          sources: [],
        },
        cmfSanctions: { total: 0, items: [] },
        pjud: { civilTotal: 1, laborTotal: 0, laborCollectionTotal: 0, ttaTotal: 0, samples: [] },
        legalCitations: [],
      }),
    },
  });

  // 4. Fondos por Rendir (Abierto activo, Abierto próximo a cierre urgente, y Cerrado liquidado)
  const fundNorte = await prisma.fund.create({
    data: {
      organizationId: org.id,
      name: "Fondo Obra Norte — Materiales y Viáticos",
      code: "#ObraNorte",
      ownerName: "Carlos Méndez (Jefe de Obra)",
      ownerRut: "18.332.510-8",
      accessPin: "1234",
      budgetAmount: 1_500_000,
      spentAmount: 345_000,
      status: "OPEN",
      closingDate: new Date("2026-12-22"),
      costCenterId: ccObraNorte.id,
    },
  });

  const fundSur = await prisma.fund.create({
    data: {
      organizationId: org.id,
      name: "Caja Chica Mantención Sur",
      code: "#MantencionSur",
      ownerName: "Daniela Rojas (Operaciones)",
      ownerRut: "17.441.820-9",
      accessPin: "5678",
      budgetAmount: 800_000,
      spentAmount: 195_000,
      status: "OPEN",
      closingDate: new Date("2026-12-10"), // Cierra en 4 días → alerta urgente
      costCenterId: ccMantSur.id,
    },
  });

  const fundValpo = await prisma.fund.create({
    data: {
      organizationId: org.id,
      name: "Fondo Cierre Obra Valparaíso",
      code: "#CierreObraValpo",
      ownerName: "Roberto Paredes (Supervisor)",
      ownerRut: "15.892.340-8",
      accessPin: "9012",
      budgetAmount: 600_000,
      spentAmount: 542_000,
      status: "CLOSED",
      closingDate: new Date("2026-11-30"),
      costCenterId: ccValpo.id,
    },
  });

  // 5. Documentos AP (Proveedores), AR (Clientes) y EXPENSE (Rendiciones y Gastos)
  // --- A. FACTURAS DE PROVEEDORES (AP) ---
  const docHormigonesPaid = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "1795",
      issueDate: new Date("2026-11-28"),
      dueDate: new Date("2026-12-05"),
      netAmount: 1_411_765,
      taxAmount: 268_235,
      totalAmount: 1_680_000,
      paidAmount: 1_680_000,
      status: "PAID",
      purchaseOrderNumber: "OC-2026-0361",
      category: "Materiales de Obra",
      costCenterId: ccObraNorte.id,
      createdByUserId: treasurerUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: hormigones.id,
    },
  });

  const docEntelPaid = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "904118",
      issueDate: new Date("2026-12-01"),
      dueDate: new Date("2026-12-10"),
      netAmount: 108_395,
      taxAmount: 20_595,
      totalAmount: 128_990,
      paidAmount: 128_990,
      status: "PAID",
      category: "Servicios Básicos (Luz / Agua / Internet)",
      costCenterId: ccAdmin.id,
      createdByUserId: treasurerUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: entel.id,
    },
  });

  const docHcp1 = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "4821",
      issueDate: new Date("2026-12-01"),
      dueDate: new Date("2026-12-31"),
      netAmount: 378_151,
      taxAmount: 71_849,
      totalAmount: 450_000,
      status: "APPROVED",
      purchaseOrderNumber: "OC-2026-0380",
      category: "Servicios TI",
      costCenterId: ccAdmin.id,
      createdByUserId: treasurerUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: hcp.id,
    },
  });

  const docHcp2 = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "4890",
      issueDate: new Date("2026-12-02"),
      dueDate: new Date("2027-01-01"),
      netAmount: 630_252,
      taxAmount: 119_748,
      totalAmount: 750_000,
      status: "APPROVED",
      purchaseOrderNumber: "OC-2026-0384",
      category: "Servicios TI",
      costCenterId: ccAdmin.id,
      createdByUserId: treasurerUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: hcp.id,
    },
  });

  const docItauAp = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "55102",
      issueDate: new Date("2026-12-02"),
      dueDate: new Date("2026-12-10"),
      netAmount: 155_462,
      taxAmount: 29_538,
      totalAmount: 185_000,
      status: "APPROVED",
      category: "Comisiones Bancarias",
      costCenterId: ccAdmin.id,
      createdByUserId: treasurerUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: itau.id,
    },
  });

  const docSodimacAp = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "774102",
      issueDate: new Date("2026-12-04"),
      dueDate: new Date("2026-12-20"),
      netAmount: 1_050_420,
      taxAmount: 199_580,
      totalAmount: 1_250_000,
      status: "APPROVED",
      purchaseOrderNumber: "OC-2026-0388",
      category: "Materiales de Obra",
      costCenterId: ccObraNorte.id,
      createdByUserId: treasurerUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: sodimac.id,
    },
  });

  // DOLOR 1: Factura cedida a Factoring (Ley 19.983) + Proveedor con riesgo alto
  const docFactoring = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "9920",
      issueDate: new Date("2026-12-02"),
      dueDate: new Date("2026-12-15"),
      netAmount: 1_596_639,
      taxAmount: 303_361,
      totalAmount: 1_900_000,
      status: "BLOCKED",
      isFactoringCeded: true,
      factoringEntity: "Cumplo Factoring S.A.",
      factoringRut: "76.294.180-5",
      factoringBankInfo: JSON.stringify({
        bank: "Banco de Chile",
        accountType: "Cuenta Corriente",
        accountNumber: "00-76294180-05",
      }),
      category: "Arriendo Maquinaria",
      costCenterId: ccObraNorte.id,
      createdByUserId: treasurerUser.id,
      notes:
        "Frenada por Ley 19.983: factura cedida a Cumplo Factoring S.A. y proveedor con 3 causas de cobranza laboral. Redirigir pago al cesionario.",
      counterpartyId: pacifico.id,
    },
  });

  // DOLOR 2: Factura sobre umbral ($2.500.000) sin Orden de Compra
  const docHormigonesNoOc = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "1842",
      issueDate: new Date("2026-12-05"),
      dueDate: new Date("2026-12-28"),
      netAmount: 2_899_160,
      taxAmount: 550_840,
      totalAmount: 3_450_000,
      status: "REVIEW",
      purchaseOrderNumber: null,
      category: "Materiales de Obra",
      costCenterId: ccObraNorte.id,
      createdByUserId: treasurerUser.id,
      notes:
        "Retenida por política: monto ($3.450.000) supera el umbral de $2.500.000 sin Orden de Compra asociada.",
      counterpartyId: hormigones.id,
    },
  });

  // DOLOR 3: Factura por WhatsApp aprobada tras revisión, lista para conciliar contra glosa ambigua ("TEF A JUAN PEREZ")
  const docAbas = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AP",
      source: "WHATSAPP",
      docType: "FACTURA",
      folio: "104",
      issueDate: new Date("2026-12-03"),
      dueDate: new Date("2026-12-18"),
      netAmount: 403_361,
      taxAmount: 76_639,
      totalAmount: 480_000,
      status: "APPROVED",
      category: "Servicios TI",
      costCenterId: ccAdmin.id,
      createdByUserId: submitterUser.id,
      approvedByUserId: approverUser.id,
      notes:
        "Recibida por WhatsApp y aprobada por Gerencia tras validar recepción del servicio. Lista para conciliar contra cartola bancaria.",
      counterpartyId: abas.id,
    },
  });

  // --- B. FACTURAS DE VENTA / CUENTAS POR COBRAR (AR) ---
  // 1) Sodimac AR -> habilita Netting de $850.000 y pausa cobranza automáticamente
  const docSodimacAr = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AR",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "305",
      issueDate: new Date("2026-12-01"),
      dueDate: new Date("2026-12-16"),
      netAmount: 714_286,
      taxAmount: 135_714,
      totalAmount: 850_000,
      status: "APPROVED",
      category: "Mantención Tienda",
      costCenterId: ccMantSur.id,
      counterpartyId: sodimac.id,
    },
  });

  // 2) Inmobiliaria Costanera Sur -> con Promesa de Pago (pausada por cobranza inteligente)
  const docInmobAr = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AR",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "298",
      issueDate: new Date("2026-10-20"),
      dueDate: new Date("2026-11-19"),
      netAmount: 2_941_176,
      taxAmount: 558_824,
      totalAmount: 3_500_000,
      status: "PROMISED_TO_PAY",
      promisedPayDate: new Date("2026-12-12"),
      lastReminderAt: new Date("2026-12-03"),
      reminderCount: 1,
      collectionNotes: "Tesorería confirmó transferencia en nómina del viernes 12/12.",
      category: "Obras Civiles",
      costCenterId: ccObraNorte.id,
      counterpartyId: inmobiliariaSur.id,
    },
  });

  // 3) Logística Industrial Central -> vencida 42 días, lista para cobranza con link Payku
  const docLogisticaAr = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AR",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "271",
      issueDate: new Date("2026-09-25"),
      dueDate: new Date("2026-10-25"),
      netAmount: 1_470_588,
      taxAmount: 279_412,
      totalAmount: 1_750_000,
      status: "APPROVED",
      lastReminderAt: new Date("2026-11-28"),
      reminderCount: 2,
      category: "Habilitación Bodega",
      costCenterId: ccObraNorte.id,
      counterpartyId: logisticaCentral.id,
    },
  });

  // 4) Constructora Pacífico Norte -> YA COBRADA ONLINE VÍA PAYKU (historia de éxito end-to-end!)
  const docPacificoNorteAr = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "AR",
      source: "WEB_UPLOAD",
      docType: "FACTURA",
      folio: "289",
      issueDate: new Date("2026-11-15"),
      dueDate: new Date("2026-12-05"),
      netAmount: 1_806_723,
      taxAmount: 343_277,
      totalAmount: 2_150_000,
      paidAmount: 2_150_000,
      status: "PAID",
      lastReminderAt: new Date("2026-12-03"),
      reminderCount: 1,
      collectionNotes: "Pagada online vía link Payku; conciliada y contabilizada automáticamente.",
      category: "Obras Civiles",
      costCenterId: ccObraNorte.id,
      counterpartyId: pacificoNorte.id,
    },
  });

  await prisma.paykuPayment.create({
    data: {
      organizationId: org.id,
      documentId: docPacificoNorteAr.id,
      kind: "CHECKOUT",
      orderId: "AR-289-20261204",
      paykuId: "trx_pk_289_cl",
      paymentUrl: "https://app.payku.cl/pago/trx_pk_289_cl",
      amount: 2_150_000,
      currency: "CLP",
      status: "SUCCESS",
      beneficiaryName: pacificoNorte.name,
      beneficiaryRut: pacificoNorte.rut,
      paymentMethod: 99,
      paidAt: new Date("2026-12-04T15:22:00Z"),
      createdByUserId: treasurerUser.id,
    },
  });

  // --- C. RENDICIONES DE FONDOS Y GASTOS DIRECTOS (EXPENSE) ---
  const docSodimacExp = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "WHATSAPP",
      docType: "BOLETA",
      folio: "88120",
      issueDate: new Date("2026-12-04"),
      netAmount: 205_882,
      taxAmount: 39_118,
      totalAmount: 245_000,
      paidAmount: 245_000,
      status: "PAID",
      category: "Materiales de Obra",
      fundId: fundNorte.id,
      costCenterId: ccObraNorte.id,
      createdByUserId: submitterUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: sodimac.id,
    },
  });

  // DOLOR 4: Boleta duplicada exacta enviada por error al mismo fondo
  const docExpDup = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "WHATSAPP",
      docType: "BOLETA",
      folio: "88120",
      issueDate: new Date("2026-12-04"),
      netAmount: 205_882,
      taxAmount: 39_118,
      totalAmount: 245_000,
      status: "REVIEW",
      duplicateStatus: "EXACT_DATA",
      category: "Materiales de Obra",
      notes:
        "Frenada por duplicado: la boleta Sodimac #88120 ($245.000) ya fue rendida en #ObraNorte.",
      fundId: fundNorte.id,
      costCenterId: ccObraNorte.id,
      createdByUserId: submitterUser.id,
      counterpartyId: sodimac.id,
    },
  });

  const docCopecExp = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "PORTAL",
      docType: "BOLETA",
      folio: "44910",
      issueDate: new Date("2026-12-05"),
      netAmount: 57_563,
      taxAmount: 10_937,
      totalAmount: 68_500,
      status: "APPROVED",
      category: "Combustible y Peajes",
      notes: "Rendido en portal móvil por RUT 18.332.510-8",
      fundId: fundNorte.id,
      costCenterId: ccObraNorte.id,
      createdByUserId: submitterUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: copec.id,
    },
  });

  await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "PORTAL",
      docType: "BOLETA",
      folio: "1902",
      issueDate: new Date("2026-12-03"),
      netAmount: 26_471,
      taxAmount: 5_029,
      totalAmount: 31_500,
      status: "APPROVED",
      category: "Alimentación",
      notes: "Colación cuadrilla Obra Norte — dentro del tope automático ($35.000).",
      fundId: fundNorte.id,
      costCenterId: ccObraNorte.id,
      createdByUserId: submitterUser.id,
      approvedByUserId: approverUser.id,
      counterpartyId: parrillaCordillera.id,
    },
  });

  // DOLOR 5: Boleta de alimentación excede tope de política ($35.000)
  const docFoodOverLimit = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "PORTAL",
      docType: "BOLETA",
      folio: "1948",
      issueDate: new Date("2026-12-05"),
      netAmount: 48_739,
      taxAmount: 9_261,
      totalAmount: 58_000,
      status: "REVIEW",
      category: "Alimentación",
      notes:
        "Almuerzo reunión terreno ($58.000) supera el tope automático de Alimentación ($35.000). Requiere visto bueno.",
      fundId: fundNorte.id,
      costCenterId: ccObraNorte.id,
      createdByUserId: submitterUser.id,
      counterpartyId: parrillaCordillera.id,
    },
  });

  // Rendición en #MantencionSur
  const docMantSurExp = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "PORTAL",
      docType: "BOLETA",
      folio: "6231",
      issueDate: new Date("2026-12-02"),
      netAmount: 163_866,
      taxAmount: 31_134,
      totalAmount: 195_000,
      status: "APPROVED",
      category: "Otros Gastos",
      notes: "Repuestos iluminación de emergencia · Mantención Sur.",
      fundId: fundSur.id,
      costCenterId: ccMantSur.id,
      counterpartyId: ferreteriaSur.id,
    },
  });

  // Rendición en fondo cerrado #CierreObraValpo
  await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "PORTAL",
      docType: "BOLETA",
      folio: "5890",
      issueDate: new Date("2026-11-27"),
      netAmount: 455_462,
      taxAmount: 86_538,
      totalAmount: 542_000,
      paidAmount: 542_000,
      status: "PAID",
      category: "Materiales de Obra",
      notes: "Materiales eléctricos de entrega final Obra Valparaíso. Fondo liquidado.",
      fundId: fundValpo.id,
      costCenterId: ccValpo.id,
      approvedByUserId: approverUser.id,
      counterpartyId: ferreteriaSur.id,
    },
  });

  // Gasto bancario directo ya conciliado (TAG Autopista Central)
  const docAutopistaPaid = await prisma.document.create({
    data: {
      organizationId: org.id,
      direction: "EXPENSE",
      source: "WEB_UPLOAD",
      docType: "GASTO_BANCARIO",
      folio: "TAG-1226",
      issueDate: new Date("2026-12-03"),
      netAmount: 96_400,
      taxAmount: 0,
      totalAmount: 96_400,
      paidAmount: 96_400,
      status: "PAID",
      category: "Combustible y Peajes",
      notes: "Cargo TAG flota camionetas conciliado automáticamente por regla aprendida.",
      costCenterId: ccObraNorte.id,
      createdByUserId: treasurerUser.id,
      counterpartyId: autopistaCentral.id,
    },
  });

  // 6. Trazas de revisión (narran exactamente qué detectó Kairo en cada caso)
  await prisma.agentTrace.createMany({
    data: [
      {
        documentId: docFactoring.id,
        agentName: "AUDITOR",
        decision: "BLOCK",
        summary:
          "Pago directo bloqueado: Factura #9920 ($1.900.000) cedida a Cumplo Factoring S.A. (Ley 19.983) y emisor con 3 causas de cobranza laboral.",
        createdAt: new Date("2026-12-02T14:15:00Z"),
      },
      {
        documentId: docHormigonesPaid.id,
        agentName: "AUDITOR",
        decision: "PASS",
        summary:
          "Hormigones del Sur SpA verificada sin sanciones CMF ni cobranza laboral; OC-2026-0361 cuadrada y pago conciliado automáticamente.",
        createdAt: new Date("2026-12-02T16:40:00Z"),
      },
      {
        documentId: docAbas.id,
        agentName: "AUDITOR",
        decision: "PASS",
        summary:
          "Abastecimiento Ágil SpA sin sanciones CMF ni demandas PJUD; Gerencia validó recepción del servicio y aprobó factura #104 ($480.000).",
        createdAt: new Date("2026-12-03T15:30:00Z"),
      },
      {
        documentId: docHcp1.id,
        agentName: "AUDITOR",
        decision: "PASS",
        summary:
          "Health Consulting Partners SpA verificada en SII (Gran Empresa, +11 años, sin sanciones ni demandas).",
        createdAt: new Date("2026-12-03T15:10:00Z"),
      },
      {
        documentId: docPacificoNorteAr.id,
        agentName: "ADMINISTRATOR",
        decision: "PASS",
        summary:
          "Cobro online Payku confirmado por $2.150.000 (Factura #289). Movimiento bancario conciliado y asiento contable generado automáticamente.",
        createdAt: new Date("2026-12-04T15:23:00Z"),
      },
      {
        documentId: docExpDup.id,
        agentName: "REVIEWER",
        decision: "BLOCK",
        summary:
          "Duplicado exacto frenado: la boleta Sodimac #88120 ($245.000) ya fue rendida en #ObraNorte el 04 dic.",
        createdAt: new Date("2026-12-04T18:05:00Z"),
      },
      {
        documentId: docSodimacAp.id,
        agentName: "ADMINISTRATOR",
        decision: "LEARNED",
        summary:
          "Oportunidad de cruce de saldos con Sodimac S.A.: debes $1.250.000 y te deben $850.000. Cruza $850.000 y paga solo $400.000.",
        createdAt: new Date("2026-12-05T10:15:00Z"),
      },
      {
        documentId: docFoodOverLimit.id,
        agentName: "REVIEWER",
        decision: "WARN",
        summary:
          "Gasto en Alimentación ($58.000) excede el tope de aprobación automática ($35.000). Enviado a revisión de Gerencia.",
        createdAt: new Date("2026-12-05T14:30:00Z"),
      },
      {
        documentId: docHormigonesNoOc.id,
        agentName: "REVIEWER",
        decision: "WARN",
        summary:
          "Factura #1842 ($3.450.000) supera el umbral de $2.500.000 y no tiene Orden de Compra registrada. Requiere validación antes de nómina.",
        createdAt: new Date("2026-12-05T17:45:00Z"),
      },
    ],
  });

  // 7. Reglas aprendidas en Conciliación (Memoria Agéntica ya operando)
  await prisma.agentMemoryRule.createMany({
    data: [
      {
        organizationId: org.id,
        pattern: "PAGO ENTEL PCS",
        action: `MAP_COUNTERPARTY:${entel.rut}`,
        description: `"PAGO ENTEL PCS" → Entel PCS Telecomunicaciones S.A.`,
        timesUsed: 4,
      },
      {
        organizationId: org.id,
        pattern: "AUTOPISTA CENTRAL",
        action: `MAP_COUNTERPARTY:${autopistaCentral.rut}`,
        description: `"AUTOPISTA CENTRAL" → Autopista Central S.A. (Peajes flota)`,
        timesUsed: 3,
      },
    ],
  });

  // 8. Cuentas Bancarias, Períodos y Movimientos (Cuadratura matemática EXACTA $0)
  const principalTxsData = [
    // YA CONCILIADOS (5 movimientos que muestran a Kairo funcionando en piloto automático)
    {
      date: new Date("2026-12-01T15:00:00Z"),
      description: "PAGO FACTURA 1795 HORMIGONES DEL SUR RUT 76418250-2",
      amount: -1_680_000,
      status: "MATCHED",
      matchLevel: 1,
      txType: "NORMAL",
      reconciledAt: new Date("2026-12-02T09:10:00Z"),
      reconciledBy: "Motor Automático",
      notes: "Conciliado automáticamente (RUT y monto exacto).",
      matchDocId: docHormigonesPaid.id,
      matchReason: "RUT 76.418.250-2 y monto exacto ($1.680.000).",
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-02T14:20:00Z"),
      description: "PAGO ENTEL PCS TELECOMUNICACIONES PLAN EMPRESA",
      amount: -128_990,
      status: "MATCHED",
      matchLevel: 2,
      txType: "NORMAL",
      reconciledAt: new Date("2026-12-02T17:05:00Z"),
      reconciledBy: "Motor Automático",
      notes: "Conciliado usando regla aprendida \"PAGO ENTEL PCS\".",
      matchDocId: docEntelPaid.id,
      matchReason: "Regla recordada: \"PAGO ENTEL PCS\" → Entel PCS Telecomunicaciones S.A.",
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-03T12:15:00Z"),
      description: "CARGO TAG AUTOPISTA CENTRAL FLOTA OBRA",
      amount: -96_400,
      status: "MATCHED",
      matchLevel: 2,
      txType: "NORMAL",
      reconciledAt: new Date("2026-12-03T18:00:00Z"),
      reconciledBy: "Matías Silva (Tesorería)",
      notes: "Peajes flota camionetas clasificados por regla mensual.",
      matchDocId: docAutopistaPaid.id,
      matchReason: "Regla recordada: \"AUTOPISTA CENTRAL\" → Peajes flota.",
      confirmedByHuman: true,
    },
    {
      date: new Date("2026-12-04T15:22:00Z"),
      description: "Payku Cobro Factura #289 — Constructora Pacífico Norte S.A. (trx_pk_289_cl)",
      amount: 2_150_000,
      status: "MATCHED",
      matchLevel: 1,
      txType: "NORMAL",
      reconciledAt: new Date("2026-12-04T15:22:30Z"),
      reconciledBy: "Matías Silva (Payku)",
      notes: "Conciliado automáticamente vía Payku (cobro online · AR-289-20261204).",
      matchDocId: docPacificoNorteAr.id,
      matchReason: "Liquidación automática confirmada por Payku (trx_pk_289_cl).",
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-04T16:10:00Z"),
      description: "[Traspaso propio] TRASPASO A CTA CORRIENTE OBRAS BANCO DE CHILE",
      amount: -1_500_000,
      status: "MATCHED",
      matchLevel: 1,
      txType: "SELF_TRANSFER",
      reconciledAt: new Date("2026-12-04T16:12:00Z"),
      reconciledBy: "Importación Cartola",
      notes: "Fondeo interno hacia Cuenta Corriente Obras (sin duplicar gasto).",
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
    // POR CONCILIAR (5 casos representativos listos para probar 1:1, 1:N, regla nueva, gasto e ingreso directo)
    {
      date: new Date("2026-12-03T16:00:00Z"),
      description: "CARGO COMISION BANCO ITAU RUT 97023000-9 FACT 55102",
      amount: -185_000,
      status: "UNMATCHED",
      matchLevel: null,
      txType: "NORMAL",
      reconciledAt: null,
      reconciledBy: null,
      notes: null,
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-04T17:30:00Z"),
      description: "PAGO PROVEEDORES HEALTH CONSULTING PARTNERS",
      amount: -1_200_000,
      status: "UNMATCHED",
      matchLevel: null,
      txType: "NORMAL",
      reconciledAt: null,
      reconciledBy: null,
      notes: null,
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-04T18:10:00Z"),
      description: "TEF A JUAN PEREZ REPRESENTANTE SIN GLOSA",
      amount: -480_000,
      status: "UNMATCHED",
      matchLevel: null,
      txType: "NORMAL",
      reconciledAt: null,
      reconciledBy: null,
      notes: null,
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-05T13:45:00Z"),
      description: "CARGO COPEC ESTACION SERVICIO LAS CONDES",
      amount: -64_500,
      status: "UNMATCHED",
      matchLevel: null,
      txType: "NORMAL",
      reconciledAt: null,
      reconciledBy: null,
      notes: null,
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-05T18:00:00Z"),
      description: "ABONO INTERESES DEPOSITO A PLAZO BANCOESTADO",
      amount: 112_400,
      status: "UNMATCHED",
      matchLevel: null,
      txType: "NORMAL",
      reconciledAt: null,
      reconciledBy: null,
      notes: null,
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
  ];

  const obrasTxsData = [
    {
      date: new Date("2026-12-04T16:11:00Z"),
      description: "[Traspaso propio] ABONO DESDE CTA PRINCIPAL BANCOESTADO",
      amount: 1_500_000,
      status: "MATCHED",
      matchLevel: 1,
      txType: "SELF_TRANSFER",
      reconciledAt: new Date("2026-12-04T16:12:00Z"),
      reconciledBy: "Importación Cartola",
      notes: "Contrapartida de traspaso propio desde BancoEstado.",
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
    {
      date: new Date("2026-12-04T17:15:00Z"),
      description: "COMPRA SODIMAC CONSTRUCTOR BOLETA 88120 OBRA NORTE",
      amount: -245_000,
      status: "MATCHED",
      matchLevel: 1,
      txType: "NORMAL",
      reconciledAt: new Date("2026-12-05T09:00:00Z"),
      reconciledBy: "Matías Silva (Tesorería)",
      notes: "Boleta #88120 rendida por Carlos Méndez en #ObraNorte.",
      matchDocId: docSodimacExp.id,
      matchReason: "Monto exacto + boleta Sodimac #88120.",
      confirmedByHuman: true,
    },
    {
      date: new Date("2026-12-05T11:30:00Z"),
      description: "COMPRA COMBUSTIBLE COPEC BOLETA 44910 OBRA NORTE",
      amount: -68_500,
      status: "UNMATCHED",
      matchLevel: null,
      txType: "NORMAL",
      reconciledAt: null,
      reconciledBy: null,
      notes: null,
      matchDocId: null,
      matchReason: null,
      confirmedByHuman: false,
    },
  ];

  const endingPrincipal =
    OPENING_PRINCIPAL + principalTxsData.reduce((acc, t) => acc + t.amount, 0);
  const endingObras =
    OPENING_OBRAS + obrasTxsData.reduce((acc, t) => acc + t.amount, 0);

  const ctaPrincipal = await prisma.bankAccount.create({
    data: {
      organizationId: org.id,
      name: "Cuenta Corriente Principal",
      bankName: "BancoEstado",
      accountNumber: "00-76842190-01",
      currency: "CLP",
      openingBalance: OPENING_PRINCIPAL,
      statementEndingBalance: endingPrincipal,
    },
  });

  const ctaOperaciones = await prisma.bankAccount.create({
    data: {
      organizationId: org.id,
      name: "Cuenta Corriente Obras",
      bankName: "Banco de Chile",
      accountNumber: "00-76842190-02",
      currency: "CLP",
      openingBalance: OPENING_OBRAS,
      statementEndingBalance: endingObras,
    },
  });

  await prisma.reconciliationPeriod.createMany({
    data: [
      {
        bankAccountId: ctaPrincipal.id,
        periodKey: "2026-12",
        status: "OPEN",
        statementBalance: endingPrincipal,
      },
      {
        bankAccountId: ctaOperaciones.id,
        periodKey: "2026-12",
        status: "OPEN",
        statementBalance: endingObras,
      },
    ],
  });

  for (const tx of principalTxsData) {
    const createdTx = await prisma.bankTransaction.create({
      data: {
        organizationId: org.id,
        bankAccountId: ctaPrincipal.id,
        date: tx.date,
        description: tx.description,
        amount: tx.amount,
        status: tx.status,
        matchLevel: tx.matchLevel,
        txType: tx.txType,
        reconciledAt: tx.reconciledAt,
        reconciledBy: tx.reconciledBy,
        notes: tx.notes,
      },
    });
    if (tx.matchDocId) {
      await prisma.reconciliationMatch.create({
        data: {
          bankTransactionId: createdTx.id,
          documentId: tx.matchDocId,
          matchedAmount: Math.abs(tx.amount),
          confidence: tx.matchLevel === 1 ? 1.0 : 0.96,
          reason: tx.matchReason ?? "Conciliado automáticamente",
          confirmedByHuman: tx.confirmedByHuman,
          createdBy: tx.reconciledBy ?? "Motor Automático",
        },
      });
    }
  }

  for (const tx of obrasTxsData) {
    const createdTx = await prisma.bankTransaction.create({
      data: {
        organizationId: org.id,
        bankAccountId: ctaOperaciones.id,
        date: tx.date,
        description: tx.description,
        amount: tx.amount,
        status: tx.status,
        matchLevel: tx.matchLevel,
        txType: tx.txType,
        reconciledAt: tx.reconciledAt,
        reconciledBy: tx.reconciledBy,
        notes: tx.notes,
      },
    });
    if (tx.matchDocId) {
      await prisma.reconciliationMatch.create({
        data: {
          bankTransactionId: createdTx.id,
          documentId: tx.matchDocId,
          matchedAmount: Math.abs(tx.amount),
          confidence: 1.0,
          reason: tx.matchReason ?? "Conciliado",
          confirmedByHuman: tx.confirmedByHuman,
          createdBy: tx.reconciledBy ?? "Matías Silva (Tesorería)",
        },
      });
    }
  }

  // 9. Canal WhatsApp activo + Capturas recibidas desde terreno (incluyendo 1 incompleta para rescatar)
  await prisma.whatsAppSession.create({
    data: {
      organizationId: org.id,
      status: "CONNECTED",
      phoneNumber: "+56 9 8412 3900",
      accountName: "Tesorería · Constructora Andes",
      qrRaw: null,
      logsJson: JSON.stringify([
        {
          time: "10:18:04",
          level: "warn",
          message:
            "Foto recibida desde Obra Norte con folio parcialmente borroso. Guardada en Recibidos por WhatsApp para completar.",
        },
        {
          time: "18:05:12",
          level: "warn",
          message:
            "Duplicado frenado: Boleta Sodimac #88120 ($245.000) ya estaba rendida en #ObraNorte.",
        },
        {
          time: "14:42:31",
          level: "success",
          message:
            "Boleta Sodimac #88120 ($245.000) leída y descontada de #ObraNorte automáticamente.",
        },
        {
          time: "11:20:08",
          level: "success",
          message:
            "PDF Factura #104 de Abastecimiento Ágil SpA ($480.000) leído y aprobado por Gerencia tras validar recepción.",
        },
        {
          time: "09:00:00",
          level: "info",
          message: "Canal de WhatsApp vinculado con +56 9 8412 3900.",
        },
      ]),
    },
  });

  await prisma.documentCapture.createMany({
    data: [
      {
        organizationId: org.id,
        provider: "whatsapp",
        channelAccount: "+56984123900",
        sourceMessageId: "wa-20261203-abas-104",
        mimeType: "application/pdf",
        contentHash: "hash-20261203-abas-104",
        extractedFields: JSON.stringify({
          tipo_documento: "FACTURA",
          rut_emisor: "78.078.262-5",
          razon_social: "Abastecimiento Ágil SpA",
          folio: "104",
          fecha: "2026-12-03",
          monto_neto: 403_361,
          iva: 76_639,
          monto_total: 480_000,
          moneda: "CLP",
        }),
        status: "LINKED",
        documentId: docAbas.id,
        createdAt: new Date("2026-12-03T11:20:00Z"),
      },
      {
        organizationId: org.id,
        provider: "whatsapp",
        channelAccount: "+56984123900",
        sourceMessageId: "wa-20261204-sodimac-88120",
        mimeType: "application/pdf",
        contentHash: "hash-20261204-sodimac-88120",
        extractedFields: JSON.stringify({
          tipo_documento: "BOLETA",
          rut_emisor: "96.792.430-K",
          razon_social: "Sodimac S.A.",
          folio: "88120",
          fecha: "2026-12-04",
          monto_neto: 205_882,
          iva: 39_118,
          monto_total: 245_000,
          moneda: "CLP",
        }),
        status: "LINKED",
        documentId: docSodimacExp.id,
        createdAt: new Date("2026-12-04T14:42:00Z"),
      },
      {
        organizationId: org.id,
        provider: "whatsapp",
        channelAccount: "+56984123900",
        sourceMessageId: "wa-20261206-terreno-pendiente",
        mimeType: "application/pdf",
        contentHash: "hash-20261206-terreno-pendiente",
        extractedFields: JSON.stringify({
          tipo_documento: "BOLETA",
          rut_emisor: null,
          razon_social: "Ferretería local Obra Norte",
          folio: null,
          fecha: "2026-12-06",
          monto_total: 38_900,
          moneda: "CLP",
          categoria_sugerida: "Materiales de Obra",
          nota: "Enviada por Carlos Méndez (#ObraNorte). Foto térmica con RUT y folio poco legibles; monto y comercio leídos automáticamente.",
        }),
        status: "REVIEW",
        documentId: null,
        createdAt: new Date("2026-12-06T10:18:00Z"),
      },
    ],
  });

  // 10. Asientos Contables Cuadrados (Debe === Haber) + Estado de Exportación ERP
  // Dejamos docCopecExp y docMantSurExp sin centralizar aún para mostrar el botón "Centralizar documentos (2)" en vivo!
  const seedDocsForAccounting = [
    { doc: { ...docHormigonesPaid, counterparty: hormigones }, exported: true },
    { doc: { ...docEntelPaid, counterparty: entel }, exported: true },
    { doc: { ...docPacificoNorteAr, counterparty: pacificoNorte }, exported: true },
    { doc: { ...docHcp1, counterparty: hcp }, exported: false },
    { doc: { ...docHcp2, counterparty: hcp }, exported: false },
    { doc: { ...docSodimacAp, counterparty: sodimac }, exported: false },
    { doc: { ...docSodimacAr, counterparty: sodimac }, exported: false },
    { doc: { ...docSodimacExp, counterparty: sodimac }, exported: false },
    { doc: { ...docAutopistaPaid, counterparty: autopistaCentral }, exported: false },
  ];

  let entryNum = 1;
  for (const item of seedDocsForAccounting) {
    const built = buildJournalEntryForDocument(item.doc, accounts);
    await prisma.journalEntry.create({
      data: {
        organizationId: org.id,
        entryNumber: entryNum++,
        date: built.date,
        gloss: built.gloss,
        sourceType: built.sourceType,
        sourceId: built.sourceId,
        status: item.exported ? "EXPORTED" : "POSTED",
        exportedFormat: item.exported ? "NUBOX" : null,
        exportedAt: item.exported ? new Date("2026-12-04T19:00:00Z") : null,
        createdBy: treasurerUser.name,
        lines: {
          create: built.lines.map((l) => ({
            accountId: l.accountId,
            costCenterId: l.costCenterId,
            counterpartyRut: l.counterpartyRut,
            description: l.description,
            debit: l.debit,
            credit: l.credit,
          })),
        },
      },
    });
  }

  // Asiento de cobro online Payku (Banco Cuenta Corriente vs Clientes Nacionales por Cobrar)
  const bankAcc = accounts.find((a) => a.code === "110101");
  const arAcc = accounts.find((a) => a.code === "110301");
  if (bankAcc && arAcc) {
    await prisma.journalEntry.create({
      data: {
        organizationId: org.id,
        entryNumber: entryNum++,
        date: new Date("2026-12-04T15:23:00Z"),
        gloss: `Cobro Payku Factura #289 — ${pacificoNorte.name}`,
        sourceType: "RECONCILIATION",
        sourceId: "AR-289-20261204",
        status: "POSTED",
        createdBy: "Matías Silva (Payku)",
        lines: {
          create: [
            {
              accountId: bankAcc.id,
              costCenterId: ccObraNorte.id,
              counterpartyRut: pacificoNorte.rut,
              description: "Ingreso Payku Factura #289 (trx_pk_289_cl)",
              debit: 2_150_000,
              credit: 0,
            },
            {
              accountId: arAcc.id,
              costCenterId: ccObraNorte.id,
              counterpartyRut: pacificoNorte.rut,
              description: `Cancelación CxC ${pacificoNorte.name} #289`,
              debit: 0,
              credit: 2_150_000,
            },
          ],
        },
      },
    });
  }

  // 11. Automatizaciones activas con historial real de ejecuciones
  const starterMeta: Record<
    string,
    { runCount: number; lastRunAt: Date; lastRunSummary: string; matchedCount: number; totalAmount: number }
  > = {
    "smart-dunning": {
      runCount: 3,
      lastRunAt: new Date("2026-12-05T13:00:00Z"),
      lastRunSummary:
        "1 cobranza enviada ($1.750.000) · 2 pausadas automáticamente (Sodimac por cruce de saldos e Inmobiliaria Costanera Sur por promesa).",
      matchedCount: 1,
      totalAmount: 1_750_000,
    },
    "fund-closing": {
      runCount: 2,
      lastRunAt: new Date("2026-12-05T15:30:00Z"),
      lastRunSummary:
        "2 recordatorios de rendición preparados ($1.760.000 por rendir en #MantencionSur y #ObraNorte).",
      matchedCount: 2,
      totalAmount: 1_760_000,
    },
    "pre-payroll-croma": {
      runCount: 4,
      lastRunAt: new Date("2026-12-05T18:15:00Z"),
      lastRunSummary:
        "Control preventivo completado: 4 proveedores aprobados sin alertas; Arriendos Pacífico retenido fuera de nómina.",
      matchedCount: 1,
      totalAmount: 1_900_000,
    },
    "ap-no-po-guard": {
      runCount: 2,
      lastRunAt: new Date("2026-12-05T17:46:00Z"),
      lastRunSummary:
        "1 factura sobre $2.500.000 sin OC retenida (Hormigones del Sur #1842 · $3.450.000) y notificada a Gerencia.",
      matchedCount: 1,
      totalAmount: 3_450_000,
    },
  };

  for (const tpl of SHORTCUT_TEMPLATES.filter((t) => t.starter)) {
    const meta = starterMeta[tpl.key];
    const createdRule = await prisma.automationRule.create({
      data: {
        organizationId: org.id,
        name: tpl.name,
        description: tpl.description,
        icon: tpl.icon,
        color: tpl.color,
        enabled: tpl.enabled,
        triggerType: tpl.triggerType,
        triggerConfig: JSON.stringify(tpl.triggerConfig),
        conditionsJson: JSON.stringify(tpl.conditions),
        actionsJson: JSON.stringify(tpl.actions),
        runCount: meta?.runCount ?? 1,
        lastRunAt: meta?.lastRunAt ?? new Date("2026-12-05T16:00:00Z"),
        lastRunStatus: "SUCCESS",
        lastRunSummary: meta?.lastRunSummary ?? "Ejecutado correctamente.",
        createdBy: adminUser.name,
      },
    });

    await prisma.backgroundJob.create({
      data: {
        organizationId: org.id,
        type: `SHORTCUT:${tpl.triggerType}`,
        status: "COMPLETED",
        payloadJson: JSON.stringify({ ruleId: createdRule.id, ruleName: createdRule.name }),
        resultJson: JSON.stringify({
          ruleId: createdRule.id,
          ruleName: createdRule.name,
          matchedCount: meta?.matchedCount ?? 1,
          totalAmount: meta?.totalAmount ?? 0,
          summary: meta?.lastRunSummary ?? "Ejecución completada.",
        }),
        attempts: 1,
        startedAt: meta?.lastRunAt ?? new Date("2026-12-05T16:00:00Z"),
        completedAt: meta?.lastRunAt ?? new Date("2026-12-05T16:00:05Z"),
        createdBy: treasurerUser.name,
      },
    });
  }

  // 12. Bitácora cronológica de auditoría (cuenta la historia end-to-end de la semana)
  await prisma.auditLog.createMany({
    data: [
      {
        organizationId: org.id,
        userId: adminUser.id,
        userName: adminUser.name,
        userRole: "ADMIN",
        action: "ORGANIZATION_CREATED",
        entityType: "ORGANIZATION",
        entityId: org.id,
        summary:
          "Constructora Andes SpA configurada con plan de cuentas chileno, 4 centros de costo y políticas de aprobación (OC ≥ $2.500.000, alimentación ≤ $35.000).",
        createdAt: new Date("2026-12-01T09:00:00Z"),
      },
      {
        organizationId: org.id,
        userId: treasurerUser.id,
        userName: treasurerUser.name,
        userRole: "TREASURER",
        action: "FUND_CLOSED",
        entityType: "FUND",
        entityId: fundValpo.id,
        summary:
          "Fondo #CierreObraValpo cerrado y liquidado: $542.000 rendidos de $600.000 · devolución de $58.000 registrada en tesorería.",
        createdAt: new Date("2026-12-01T11:30:00Z"),
      },
      {
        organizationId: org.id,
        userId: treasurerUser.id,
        userName: treasurerUser.name,
        userRole: "TREASURER",
        action: "DOCUMENT_BLOCKED",
        entityType: "DOCUMENT",
        entityId: docFactoring.id,
        summary:
          "Factura #9920 de Arriendos Industriales Pacífico ($1.900.000) bloqueada antes de nómina: cedida a Cumplo Factoring S.A. (Ley 19.983) y proveedor con 3 causas laborales.",
        createdAt: new Date("2026-12-02T14:15:00Z"),
      },
      {
        organizationId: org.id,
        userId: treasurerUser.id,
        userName: treasurerUser.name,
        userRole: "TREASURER",
        action: "RECONCILIATION_RULE_LEARNED",
        entityType: "RECONCILIATION",
        summary:
          "Regla aprendida aplicada automáticamente: \"PAGO ENTEL PCS\" concilió Factura #904118 ($128.990) sin intervención manual.",
        createdAt: new Date("2026-12-02T17:05:00Z"),
      },
      {
        organizationId: org.id,
        userId: approverUser.id,
        userName: approverUser.name,
        userRole: "APPROVER",
        action: "DOCUMENT_APPROVED",
        entityType: "DOCUMENT",
        entityId: docSodimacAp.id,
        summary:
          "Factura Sodimac S.A. #774102 ($1.250.000 · OC-2026-0388) aprobada por Gerencia. Kairo detectó cruce de saldos disponible por $850.000.",
        createdAt: new Date("2026-12-04T11:00:00Z"),
      },
      {
        organizationId: org.id,
        userId: treasurerUser.id,
        userName: treasurerUser.name,
        userRole: "TREASURER",
        action: "PAYKU_CHECKOUT_PAID",
        entityType: "DOCUMENT",
        entityId: docPacificoNorteAr.id,
        summary:
          "Cobro online confirmado vía Payku para Constructora Pacífico Norte S.A. #289 ($2.150.000). Conciliación bancaria y asiento contable generados automáticamente.",
        createdAt: new Date("2026-12-04T15:23:00Z"),
      },
      {
        organizationId: org.id,
        userId: submitterUser.id,
        userName: submitterUser.name,
        userRole: "SUBMITTER",
        action: "EXPENSE_SUBMITTED_PORTAL",
        entityType: "DOCUMENT",
        entityId: docExpDup.id,
        summary:
          "Boleta duplicada #88120 de Sodimac ($245.000) retenida automáticamente en #ObraNorte antes de duplicar descuento del fondo.",
        createdAt: new Date("2026-12-04T18:05:00Z"),
      },
      {
        organizationId: org.id,
        userId: treasurerUser.id,
        userName: treasurerUser.name,
        userRole: "TREASURER",
        action: "ACCOUNTING_EXPORTED",
        entityType: "ACCOUNTING",
        summary:
          "3 asientos contables cuadrados (partida doble) exportados a Nubox.",
        createdAt: new Date("2026-12-04T19:00:00Z"),
      },
      {
        organizationId: org.id,
        userId: treasurerUser.id,
        userName: treasurerUser.name,
        userRole: "TREASURER",
        action: "AUTOMATION_SMART_DUNNING_RUN",
        entityType: "AUTOMATION",
        summary:
          "Cobranza inteligente ejecutada: 1 recordatorio enviado a Logística Industrial Central (#271 · $1.750.000) y 2 pausados (Sodimac por cruce de saldos e Inmobiliaria Costanera Sur por promesa).",
        createdAt: new Date("2026-12-05T13:00:00Z"),
      },
      {
        organizationId: org.id,
        userId: treasurerUser.id,
        userName: treasurerUser.name,
        userRole: "TREASURER",
        action: "DOCUMENT_CREATED",
        entityType: "DOCUMENT",
        entityId: docHormigonesNoOc.id,
        summary:
          "Factura #1842 de Hormigones del Sur ($3.450.000) retenida en revisión por superar umbral de $2.500.000 sin Orden de Compra.",
        createdAt: new Date("2026-12-05T17:45:00Z"),
      },
    ],
  });

  // Mantener referencias usadas limpias
  void docItauAp;
  void docInmobAr;
  void docLogisticaAr;
  void docCopecExp;
  void docMantSurExp;

  console.log("Seed end-to-end de Constructora Andes SpA cargado con éxito.");
  console.log(`  - Caja disponible inicial cuadratura exacta: $${(endingPrincipal + endingObras).toLocaleString("es-CL")} CLP`);
  console.log("  - Cuentas de acceso (clave: kairo123):");
  console.log("    * admin@constructoraandes.cl (Admin)");
  console.log("    * gerencia@constructoraandes.cl (Gerencia)");
  console.log("    * tesoreria@constructoraandes.cl (Tesorería)");
  console.log("    * terreno@constructoraandes.cl (Terreno)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
