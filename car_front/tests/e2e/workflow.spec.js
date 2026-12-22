import {expect, test} from "@playwright/test";

const user = {
    id: 1,
    username: "smoke-user",
    role: "measurer",
    is_superuser: false,
};

const measurementProtocol = {
    id: 1,
    protocol_number: "00001",
    status: "measurement",
    brand_name: "KIA",
    commercial_name: "RIO",
    vin: "TESTVIN",
};

async function mockApi(page, role = "measurer") {
    await page.route("**/cars/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;

        if (path.endsWith("/get_csrf_token/")) {
            await route.fulfill({json: {csrf_token: "smoke-csrf"}});
            return;
        }

        if (path.endsWith("/get-user/")) {
            await route.fulfill({json: {...user, role}});
            return;
        }

        if (path.endsWith("/protocols/") && request.method() === "GET") {
            const protocols = role === "operator"
                ? [{...measurementProtocol, status: "operator"}]
                : [measurementProtocol];
            await route.fulfill({json: {count: protocols.length, results: protocols}});
            return;
        }

        if (path.endsWith("/protocols/1/full/") && request.method() === "GET") {
            await route.fulfill({json: measurementProtocol});
            return;
        }

        if (path.endsWith("/start-editing/") && request.method() === "POST") {
            await route.fulfill({json: {...measurementProtocol, locked_by_id: 1}});
            return;
        }

        if (path.endsWith("/brands/") && request.method() === "GET") {
            await route.fulfill({json: {count: 0, results: []}});
            return;
        }

        await route.fulfill({json: {}});
    });
}

async function authenticate(page) {
    await page.addInitScript(() => {
        localStorage.setItem("accessToken", "smoke-access");
        localStorage.setItem("refreshToken", "smoke-refresh");
    });
}

test("login route renders the authentication form", async ({page}) => {
    await page.goto("/");

    await expect(page.getByRole("button", {name: /войти/i})).toBeVisible();
    await expect(page.getByLabel(/логин/i)).toBeVisible();
    await expect(page.getByLabel(/пароль/i)).toBeVisible();
});

test("main workflow routes render with mocked API", async ({page}) => {
    await authenticate(page);
    await mockApi(page);

    await page.goto("/measurement");
    await expect(page.getByRole("heading", {name: "Рабочее место замерщика"})).toBeVisible();

    await page.goto("/protocols");
    await expect(page.getByRole("heading", {name: "Протоколы в работе"})).toBeVisible();

    await page.goto("/protocols/completed");
    await expect(page.getByRole("heading", {name: "Завершённые протоколы"})).toBeVisible();

    await page.goto("/protocols/approved");
    await expect(page.getByRole("heading", {name: "Утверждённые протоколы"})).toBeVisible();
});

test("measurer can open a protocol measurement route from the dashboard", async ({page}) => {
    await authenticate(page);
    await mockApi(page);

    await page.goto("/measurement");
    await page.getByRole("button", {name: "Продолжить замер"}).click();

    await expect(page).toHaveURL(/\/protocols\/1\/measurement$/);
});

test("photo visibility follows vehicle data and sections change places without moving photo groups", async ({page}) => {
    await authenticate(page);
    await mockApi(page);
    await page.route("**/cars/get-measurers/", (route) => route.fulfill({json: []}));
    await page.route("**/cars/protocols/1/full/", (route) => route.fulfill({
        json: {
            ...measurementProtocol,
            measurement: {fuel_type: "electric", mileage_km: 3000, glonass_button_present: true},
            photos: [],
        },
    }));
    await page.route("**/cars/protocol-photo-slots/", (route) => route.fulfill({json: [
        {photo_type: "glass_transmission_photo", title: "Измерение светопропускания стекла", group: "after_lights_geometry"},
        {photo_type: "emergency_call_photo", title: "Проверка УВЭОС", group: "after_steering_transmission"},
        {photo_type: "stand_test_photo", title: "Испытания на тормозном стенде", group: "after_steering_transmission"},
        {photo_type: "gas_test_photo", title: "Измерение параметров отработавших газов", group: "after_gas_test"},
        {photo_type: "noise_test_photo", title: "Измерение уровня шума", group: "after_brakes"},
        {photo_type: "headlight_intensity_photo", title: "Измерение силы света фар", group: "after_lights_main"},
    ]}));

    await page.goto("/protocols/1/measurement");
    const gas = page.getByText("Измерение параметров отработавших газов", {exact: true});
    const noise = page.getByText("Измерение уровня шума", {exact: true});
    const emergency = page.getByText("Проверка УВЭОС", {exact: true});
    await expect(emergency).toBeVisible();
    await expect(gas).toHaveCount(0);
    await expect(noise).toHaveCount(0);

    const ordered = await page.locator("body").evaluate((body) => {
        const find = (text) => [...body.querySelectorAll("h5, h6, p")]
            .find((element) => element.textContent.trim() === text);
        const elements = [
            "8. Осветительные приборы",
            "Измерение светопропускания стекла",
            "9. Геометрия установки световых приборов",
            "Измерение силы света фар",
        ].map(find);
        return elements.every(Boolean) && elements.slice(1).every(
            (element, index) => elements[index].compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });
    expect(ordered).toBeTruthy();

    await page.locator('select[name="fuel_type"]').selectOption("diesel");
    await expect(gas).toBeVisible();
    await expect(noise).toBeVisible();
    await page.locator('input[name="mileage_km"]').fill("2999");
    await expect(gas).toHaveCount(0);
    await expect(noise).toBeVisible();
    await page.locator('select[name="glonass_button_present"]').selectOption("false");
    await expect(emergency).toHaveCount(0);
    await page.locator('input[name="mileage_km"]').fill("3000");
    await expect(gas).toBeVisible();
});

test("operator route renders operator protocol list", async ({page}) => {
    await authenticate(page);
    await mockApi(page, "operator");

    await page.goto("/protocols");

    await expect(page.getByRole("heading", {name: "Протоколы в работе"})).toBeVisible();
    await expect(page.getByText("№ 00001")).toBeVisible();
    await expect(page.getByText("У оператора")).toBeVisible();
});
