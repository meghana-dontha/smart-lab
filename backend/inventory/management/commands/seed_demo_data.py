"""
Management command to safely seed illustrative demonstration catalogue and inventory data
for local development environments.

Enforces strict idempotency:
- Never deletes or resets existing records.
- Never overwrites existing inventory quantities.
- Confirms local development environment before running.
"""

from decimal import Decimal
from datetime import timedelta
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from inventory.models import (
    BorrowingPolicy,
    Component,
    Course,
    EquipmentUnit,
    Lab,
    LabSession,
    LabStock,
    User,
)


class Command(BaseCommand):
    help = "Safely seeds illustrative demo catalogue data into the local development database."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Simulate data creation without committing changes to the database.",
        )

    def handle(self, *args, **options):
        dry_run = options.get("dry_run", False)

        # 1. Environment Safety Check: Refuse execution outside local development or test runner
        from django.db import connection
        db_conf = connection.settings_dict
        db_name = db_conf.get("NAME", "")
        host = db_conf.get("HOST", "")
        engine = db_conf.get("ENGINE", "")

        is_test_runner = db_name.startswith("test_")
        is_local_db = (
            host in ("localhost", "127.0.0.1", "")
            or "sqlite" in engine
        )
        is_local_dev = settings.DEBUG and is_local_db

        if not (is_local_dev or is_test_runner):
            raise CommandError(
                "Refusing to seed demo data: database cannot be verified as a local development "
                f"or test environment (DEBUG={settings.DEBUG}, HOST='{host}', NAME='{db_name}')."
            )

        self.stdout.write(
            self.style.NOTICE("Initializing idempotent demo data seeding for Smart Lab RMS...")
        )

        created_counts = {
            "labs": 0,
            "components": 0,
            "policies": 0,
            "stocks": 0,
            "equipment": 0,
            "courses": 0,
            "sessions": 0,
        }

        with transaction.atomic():
            # 2. Laboratories
            labs_data = [
                {
                    "name": "Digital Systems & Microcontrollers Lab",
                    "location": "Building A, Room 201",
                    "is_active": True,
                },
                {
                    "name": "Analog Electronics & Circuit Design Lab",
                    "location": "Building B, Room 105",
                    "is_active": True,
                },
                {
                    "name": "Embedded Systems & IoT Innovation Lab",
                    "location": "Building C, Room 310",
                    "is_active": True,
                },
            ]

            labs_map = {}
            for item in labs_data:
                lab, created = Lab.objects.get_or_create(
                    name=item["name"],
                    defaults={"location": item["location"], "is_active": item["is_active"]},
                )
                labs_map[item["name"]] = lab
                if created:
                    created_counts["labs"] += 1

            # 3. Components
            components_data = [
                # Bulk consumables / prototyping components
                {
                    "name": "Breadboard (830 Tie-Points)",
                    "sku": "PROT-BRD-830",
                    "category": "Prototyping",
                    "description": "Solderless breadboard with dual power rails and 830 tie-points.",
                    "tracking_mode": Component.TrackingMode.BULK,
                },
                {
                    "name": "Resistor Assortment Kit (1/4W, 30 Values)",
                    "sku": "PASS-RES-KIT30",
                    "category": "Passive Components",
                    "description": "1/4 Watt metal film resistor assortment from 10 Ohm to 1 MOhm.",
                    "tracking_mode": Component.TrackingMode.BULK,
                },
                {
                    "name": "Through-Hole LED Pack (Red, Green, Yellow, 5mm)",
                    "sku": "OPTO-LED-5MM",
                    "category": "Optoelectronics",
                    "description": "5mm diffused LEDs (Red, Green, Yellow) with standard 20mA forward current.",
                    "tracking_mode": Component.TrackingMode.BULK,
                },
                {
                    "name": "Male-to-Male Jumper Wire Pack (65 pcs)",
                    "sku": "WIRE-JMP-MM65",
                    "category": "Prototyping",
                    "description": "Flexible multi-color male-to-male jumper wires for solderless prototyping.",
                    "tracking_mode": Component.TrackingMode.BULK,
                },
                {
                    "name": "10uF 50V Electrolytic Capacitors (Pack of 10)",
                    "sku": "PASS-CAP-10UF",
                    "category": "Passive Components",
                    "description": "Radial lead aluminum electrolytic capacitors rated for 50V.",
                    "tracking_mode": Component.TrackingMode.BULK,
                },
                # Individually tracked equipment & instruments
                {
                    "name": "Arduino Uno R3 Development Board",
                    "sku": "MCU-ARD-UNO-R3",
                    "category": "Microcontrollers",
                    "description": "ATmega328P based microcontroller board with USB interface and 14 digital I/O pins.",
                    "tracking_mode": Component.TrackingMode.INDIVIDUAL,
                },
                {
                    "name": "Digital Multimeter (True RMS, Auto-Ranging)",
                    "sku": "TEST-DMM-TRMS",
                    "category": "Test & Measurement",
                    "description": "Handheld 6000-count digital multimeter with capacitance, frequency, and temperature testing.",
                    "tracking_mode": Component.TrackingMode.INDIVIDUAL,
                },
                {
                    "name": "Rigol DS1054Z 50MHz 4-Channel Digital Oscilloscope",
                    "sku": "TEST-OSC-50M4C",
                    "category": "Test & Measurement",
                    "description": "4-channel 50MHz digital storage oscilloscope with 1GSa/s real-time sampling rate.",
                    "tracking_mode": Component.TrackingMode.INDIVIDUAL,
                },
                {
                    "name": "Adjustable Benchtop DC Power Supply (30V, 5A)",
                    "sku": "TEST-PWR-30V5A",
                    "category": "Power & Supplies",
                    "description": "Linear regulated DC bench power supply with variable 0-30V voltage and 0-5A current control.",
                    "tracking_mode": Component.TrackingMode.INDIVIDUAL,
                },
            ]

            components_map = {}
            for item in components_data:
                comp, created = Component.objects.get_or_create(
                    sku=item["sku"],
                    defaults={
                        "name": item["name"],
                        "category": item["category"],
                        "description": item["description"],
                        "tracking_mode": item["tracking_mode"],
                        "is_active": True,
                    },
                )
                components_map[item["sku"]] = comp
                if created:
                    created_counts["components"] += 1

            # 4. Borrowing Policies (Required for submitting borrow requests)
            policies_data = [
                {
                    "name": "Standard Student Borrowing Policy",
                    "role": User.Role.STUDENT,
                    "max_loan_days": 7,
                    "max_quantity_per_request": 5,
                    "max_renewals": 1,
                    "overdue_grace_hours": 24,
                    "overdue_fine_per_day": Decimal("10.00"),
                    "max_overdue_fine": Decimal("200.00"),
                },
                {
                    "name": "Standard Faculty Borrowing Policy",
                    "role": User.Role.FACULTY,
                    "max_loan_days": 30,
                    "max_quantity_per_request": 20,
                    "max_renewals": 3,
                    "overdue_grace_hours": 48,
                    "overdue_fine_per_day": Decimal("0.00"),
                    "max_overdue_fine": None,
                },
            ]

            for pol in policies_data:
                policy, created = BorrowingPolicy.objects.get_or_create(
                    role=pol["role"],
                    is_active=True,
                    defaults={
                        "name": pol["name"],
                        "max_loan_days": pol["max_loan_days"],
                        "max_quantity_per_request": pol["max_quantity_per_request"],
                        "max_renewals": pol["max_renewals"],
                        "overdue_grace_hours": pol["overdue_grace_hours"],
                        "overdue_fine_per_day": pol["overdue_fine_per_day"],
                        "max_overdue_fine": pol["max_overdue_fine"],
                        "is_active": True,
                    },
                )
                if created:
                    created_counts["policies"] += 1

            # 5. Bulk Stock Allocation (Never overwrites existing quantities if record exists)
            lab_digital = labs_map["Digital Systems & Microcontrollers Lab"]
            lab_analog = labs_map["Analog Electronics & Circuit Design Lab"]
            lab_embedded = labs_map["Embedded Systems & IoT Innovation Lab"]

            stocks_data = [
                # Lab 1: Digital Systems
                (lab_digital, components_map["PROT-BRD-830"], 60, 2),
                (lab_digital, components_map["WIRE-JMP-MM65"], 80, 0),
                (lab_digital, components_map["OPTO-LED-5MM"], 120, 5),
                (lab_digital, components_map["PASS-RES-KIT30"], 50, 1),
                # Lab 2: Analog Electronics
                (lab_analog, components_map["PROT-BRD-830"], 40, 0),
                (lab_analog, components_map["PASS-RES-KIT30"], 75, 0),
                (lab_analog, components_map["PASS-CAP-10UF"], 200, 10),
                (lab_analog, components_map["WIRE-JMP-MM65"], 50, 0),
                # Lab 3: Embedded Systems
                (lab_embedded, components_map["PROT-BRD-830"], 50, 0),
                (lab_embedded, components_map["WIRE-JMP-MM65"], 70, 0),
                (lab_embedded, components_map["OPTO-LED-5MM"], 100, 0),
            ]

            for lab_obj, comp_obj, total_qty, unavail_qty in stocks_data:
                stock, created = LabStock.objects.get_or_create(
                    lab=lab_obj,
                    component=comp_obj,
                    defaults={
                        "total_quantity": total_qty,
                        "unavailable_quantity": unavail_qty,
                    },
                )
                if created:
                    created_counts["stocks"] += 1

            # 6. Serialized Equipment Units (INDIVIDUAL tracking mode)
            equipment_data = [
                # Arduino Uno R3 in Digital Systems Lab
                (components_map["MCU-ARD-UNO-R3"], lab_digital, "ARD-UNO-001", "SN-ARD-1001", "Good"),
                (components_map["MCU-ARD-UNO-R3"], lab_digital, "ARD-UNO-002", "SN-ARD-1002", "Good"),
                (components_map["MCU-ARD-UNO-R3"], lab_digital, "ARD-UNO-003", "SN-ARD-1003", "Good"),
                (components_map["MCU-ARD-UNO-R3"], lab_digital, "ARD-UNO-004", "SN-ARD-1004", "Good"),
                # Arduino Uno R3 in Embedded Systems Lab
                (components_map["MCU-ARD-UNO-R3"], lab_embedded, "ARD-UNO-005", "SN-ARD-1005", "Good"),
                (components_map["MCU-ARD-UNO-R3"], lab_embedded, "ARD-UNO-006", "SN-ARD-1006", "Good"),
                (components_map["MCU-ARD-UNO-R3"], lab_embedded, "ARD-UNO-007", "SN-ARD-1007", "Good"),
                # Digital Multimeters in Digital Systems Lab
                (components_map["TEST-DMM-TRMS"], lab_digital, "DMM-TRMS-001", "SN-DMM-2001", "Calibrated"),
                (components_map["TEST-DMM-TRMS"], lab_digital, "DMM-TRMS-002", "SN-DMM-2002", "Calibrated"),
                # Digital Multimeters in Analog Electronics Lab
                (components_map["TEST-DMM-TRMS"], lab_analog, "DMM-TRMS-003", "SN-DMM-2003", "Calibrated"),
                (components_map["TEST-DMM-TRMS"], lab_analog, "DMM-TRMS-004", "SN-DMM-2004", "Calibrated"),
                # Oscilloscopes in Digital Systems Lab
                (components_map["TEST-OSC-50M4C"], lab_digital, "OSC-RIGOL-001", "SN-RIG-3001", "Calibrated"),
                (components_map["TEST-OSC-50M4C"], lab_digital, "OSC-RIGOL-002", "SN-RIG-3002", "Calibrated"),
                # Oscilloscopes in Analog Electronics Lab
                (components_map["TEST-OSC-50M4C"], lab_analog, "OSC-RIGOL-003", "SN-RIG-3003", "Calibrated"),
                # Benchtop DC Power Supplies in Analog Lab
                (components_map["TEST-PWR-30V5A"], lab_analog, "PWR-SUP-001", "SN-PWR-4001", "Tested OK"),
                (components_map["TEST-PWR-30V5A"], lab_analog, "PWR-SUP-002", "SN-PWR-4002", "Tested OK"),
                # Benchtop DC Power Supplies in Embedded Lab
                (components_map["TEST-PWR-30V5A"], lab_embedded, "PWR-SUP-003", "SN-PWR-4003", "Tested OK"),
            ]

            for comp_obj, lab_obj, tag, serial, notes in equipment_data:
                unit, created = EquipmentUnit.objects.get_or_create(
                    asset_tag=tag,
                    defaults={
                        "component": comp_obj,
                        "lab": lab_obj,
                        "serial_number": serial,
                        "status": EquipmentUnit.Status.AVAILABLE,
                        "condition_notes": notes,
                    },
                )
                if created:
                    created_counts["equipment"] += 1

            # 7. Courses
            courses_data = [
                ("EE201", "Electric Circuits and Network Theory"),
                ("EE304", "Microprocessors and Embedded Microcontrollers"),
                ("EC205", "Analog Electronic Circuits Laboratory"),
            ]

            courses_map = {}
            for code, name in courses_data:
                course, created = Course.objects.get_or_create(
                    code=code,
                    defaults={"name": name},
                )
                courses_map[code] = course
                if created:
                    created_counts["courses"] += 1

            # 8. Sample Lab Sessions (only if a faculty user exists)
            faculty_user = User.objects.filter(role=User.Role.FACULTY).first()
            if not faculty_user:
                # Look for superuser or admin as fallback faculty reviewer if desired
                faculty_user = User.objects.filter(is_superuser=True).first()

            if faculty_user:
                today = timezone.now().date()
                starts_a = timezone.make_aware(
                    timezone.datetime.combine(today + timedelta(days=1), timezone.datetime.min.time().replace(hour=10))
                )
                ends_a = starts_a + timedelta(hours=2)
                starts_b = timezone.make_aware(
                    timezone.datetime.combine(today + timedelta(days=2), timezone.datetime.min.time().replace(hour=14))
                )
                ends_b = starts_b + timedelta(hours=2)

                sample_sessions = [
                    (courses_map["EE304"], lab_digital, starts_a, ends_a, 28),
                    (courses_map["EC205"], lab_analog, starts_b, ends_b, 24),
                ]
                for course_obj, lab_obj, starts, ends, expected in sample_sessions:
                    # Skip if a session for this course and lab already exists
                    existing = LabSession.objects.filter(course=course_obj, lab=lab_obj).first()
                    if not existing:
                        LabSession.objects.create(
                            course=course_obj,
                            lab=lab_obj,
                            faculty=faculty_user,
                            starts_at=starts,
                            ends_at=ends,
                            expected_students=expected,
                        )
                        created_counts["sessions"] += 1

            if dry_run:
                transaction.set_rollback(True)
                self.stdout.write(
                    self.style.WARNING(
                        f"[DRY-RUN] Simulated creation: {created_counts}. Rolled back."
                    )
                )
                return

        self.stdout.write(
            self.style.SUCCESS(
                f"Successfully seeded demo catalogue data:\n"
                f"  - Laboratories: {created_counts['labs']} created\n"
                f"  - Components: {created_counts['components']} created\n"
                f"  - Borrowing Policies: {created_counts['policies']} created\n"
                f"  - LabStock Records: {created_counts['stocks']} created\n"
                f"  - Equipment Units: {created_counts['equipment']} created\n"
                f"  - Courses: {created_counts['courses']} created\n"
                f"  - Lab Sessions: {created_counts['sessions']} created"
            )
        )
